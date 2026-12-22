import pg from 'pg';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS topics (
    id serial PRIMARY KEY,
    name text NOT NULL,
    any_terms text[] NOT NULL DEFAULT '{}',
    must_terms text[] NOT NULL DEFAULT '{}',
    exclude_terms text[] NOT NULL DEFAULT '{}',
    sort text NOT NULL DEFAULT 'newest',
    checked_at timestamptz,
    checking_since timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS sites (
    id serial PRIMARY KEY,
    topic_id int NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    url text NOT NULL,
    feed_url text,
    method text,
    error text,
    searched_for text,
    checked_at timestamptz,
    UNIQUE (topic_id, url)
  );
  CREATE TABLE IF NOT EXISTS articles (
    id serial PRIMARY KEY,
    topic_id int NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
    site_id int NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    url text NOT NULL,
    title text NOT NULL DEFAULT '',
    excerpt text NOT NULL DEFAULT '',
    image text,
    blocks jsonb,
    text text NOT NULL DEFAULT '',
    published_at timestamptz,
    matched text[],
    in_headline boolean NOT NULL DEFAULT false,
    read_error text,
    attempts int NOT NULL DEFAULT 0,
    found_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (topic_id, url)
  );
  CREATE INDEX IF NOT EXISTS articles_list ON articles (topic_id, published_at DESC) WHERE matched IS NOT NULL;
  CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value text NOT NULL);
  CREATE TABLE IF NOT EXISTS login_failures (at timestamptz NOT NULL DEFAULT now());
`;

// The topic the site starts with. Everything here can be changed in the app.
const FIRST_TOPIC = {
  name: 'EVs',
  must: ['BYD'],
  // In quotes, so the currency in "10 billion yuan up 5%" is not mistaken for the car.
  any: ['"Yuan Up"', '"Yuan UP"', '"YUAN UP"'],
  sites: ['https://cnevpost.com/', 'https://carnewschina.com/'],
};

const store = (globalThis.__topicNews ??= {});

function pool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  store.pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 });
  return store.pool;
}

async function setup() {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(7318842)');
    await client.query(SCHEMA);
    const first = await client.query("INSERT INTO settings VALUES ('first_topic', 'added') ON CONFLICT DO NOTHING");
    if (first.rowCount) {
      const { rows } = await client.query('INSERT INTO topics (name, must_terms, any_terms) VALUES ($1, $2, $3) RETURNING id', [FIRST_TOPIC.name, FIRST_TOPIC.must, FIRST_TOPIC.any]);
      for (const url of FIRST_TOPIC.sites) await client.query('INSERT INTO sites (topic_id, url) VALUES ($1, $2)', [rows[0].id, url]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function query(sql, params) {
  store.ready ??= setup().catch((err) => {
    store.ready = null;
    throw err;
  });
  await store.ready;
  return (await pool().query(sql, params)).rows;
}

export async function closeDb() {
  await store.pool?.end();
  store.pool = store.ready = null;
}
