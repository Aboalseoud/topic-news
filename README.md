# Topic News

A website for following topics. Each topic has a name, a list of websites and
keywords. It lists the matching articles from those sites, newest first, and opens the
full text of any of them.

## How it works

- **Finding articles** (`lib/sources.js`): a site's news feed first, then its sitemap, then
  the links on its page. On WordPress sites it also searches the archive for older articles.
- **Filtering** (`lib/match.js`): "must include", "at least one of" and "exclude" keywords,
  in English and Arabic. A keyword in "quotes" matches capital letters exactly.
- **Checking** (`lib/refresh.js`): when a topic is opened and the last check is over 30
  minutes old, with the "Check now" button, and once a day (`vercel.json`).
- Sites' `robots.txt` rules are followed. If a page can't be read, its headline and link are
  still shown.

## Settings

| Name | What it is |
| --- | --- |
| `DATABASE_URL` | Postgres connection string. Tables are created on first use. |
| `APP_PASSWORD` | Password for the site, at least 8 characters. Changing it signs out every device. |
| `CRON_SECRET` | Random text that protects the daily check. |
| `APP_TIMEZONE` | Optional. Defaults to `Africa/Cairo`. |

## Run it locally

```
npm install
cp .env.example .env.local   # then fill it in
npm run dev
npm test
```

## Local version

`node local/build.mjs topic-news.html` puts the collected topics and articles into one HTML
file that opens without a server. In that file, WordPress sites with an open API can still
be updated live. Browsers block a local file from reading other sites, which then get
their articles through the GitHub job below.

## Dashboard

`dashboard.json` holds the car table: one row per trim, and for each value its source and the words
there that say it. It is filled in by hand from the articles, and `npm test` checks every value
against the collected articles. `reviewed` is the date up to which articles have been read.

`official.json` holds the specification tables from the carmakers' own sites (BYD, Geely Galaxy, GAC Aion,
Changan Nevo, Deepal, Avatr, and 22 more brands). `local/readers.mjs` reads the form of each site and
`local/maker-cars.mjs` says which car a saved file is. The job doesn't refresh it: save the pages in a folder and run
`node local/makers.mjs <folder> <date read> <yuan per dollar> <date of the rate>`. Its rows replace the
article rows of the same trims; articles only fill the columns that a site leaves out.

`facts.json` holds what was looked up by hand for a whole model: its body type, its battery type and maker, and its system languages
or powertrain where the other files don't say them. It fills gaps; only a cell with `"fix": true` replaces
what an article says, and `"when"` limits it to one powertrain or battery size.

`local/cycles.mjs` gives the rated charge cycles of batteries that a maker names, such as BYD's Blade Battery.
Its sources are in `facts.json`.

`websites.json` lists the main China website of each carmaker. They are shown under Sources and can be chosen
as the source of a value; the job doesn't read them.

`cars.json` holds what the job read by itself from launch articles (`local/cars.mjs`, with the rules in
`lib/specs.js`): one row for each trim. A value that differs by trim, where the article does not say
which trim has which, is shown as not stated, with the article's values beside it. Rows in `dashboard.json` win over it. Each article is read once, so after changing the
rules, remove an article from `cars.json` to have it read again.

**PDFs** are added in Edit topic (`local/pdf.js`). pdf.js, kept in `pdf/` and loaded only then, reads the file in the
browser; `lib/pdfspecs.js` finds the trims and their values, in English or Chinese; the person checks them on a screen
before they are saved as their own values. That screen lists every column, also those not found, to type in. Scanned PDFs have no text and can't be read.

Every "Not stated" cell has an Add button for a value and its source (link, PDF or only a name, with a date and details).
The person's own rows, values and sources stay in their browser (`local/dashboard-edit.js`) and are
laid over `dashboard.json`, so a new version of the file keeps them.

**YouTube channels**: `channels.json` lists the channels of topics that people made in their own browser, such as
`https://www.youtube.com/@name`. A channel can also be in `websites` of `topics.json`. Both are read by `local/videos.mjs` into `videos.json`, not as a website. It lists every public video with its description through
YouTube's official data service: all of them once a day, new ones every run. It needs the repository secret
`YOUTUBE_API_KEY`, passed on in `update.yml`. A channel in neither list is read by the page itself with the person's own
key, which stays in their browser (`lib/youtube.js` is shared by both). The Videos tab (`local/videos.js`) loads `videos.json` when it is opened.

**Added links** (`local/added.js`, `local/links.mjs`): the page itself searches the news websites of the dashboard's topic
that allow it (WordPress) for launch articles, at every visit and "Check now". All other links go to the job: "Check now"
starts `update.yml` with the input `links`, using the owner's fine-grained GitHub key (this repository only, permission
Actions: read and write), which stays in their browser. The job keeps the links in `links.json`, opens carmakers' pages
in Chrome and reads their tables by the rules for PDFs, but only values that stand in the column of a trim. A page that is
unclear gives a message instead of rows. They are read again every week. Never put `links.json` in a zip.

**Topics for everyone**: "Visible to everyone" in Edit topic sends the whole topic to the job in the same way. The job
keeps it under `topics` in `links.json`, reads its websites and channels like those of `topics.json`, and puts it in the
file with the id that it has in its owner's browser. Unticking or deleting it takes it out again.

**Share this view** makes a link that holds the filters, the order and changed costs. The person's own rows and
values are not in it.

## Updates on GitHub

`.github/workflows/update.yml` checks the websites every 4 hours. It saves a fresh
`topic-news.html` and `articles.json` in this repository. The page reads `articles.json` to get
new articles from sites that a browser can't read directly, such as CarNewsChina. The topics, websites and keywords it uses are in `topics.json`. It can also
be started by hand: **Actions**, **Update the news file**, **Run workflow**.
