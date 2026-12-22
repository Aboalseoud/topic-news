import './globals.css';

export const metadata = { title: 'Topic News', description: 'News on the topics you follow' };
export const viewport = { width: 'device-width', initialScale: 1, themeColor: [{ media: '(prefers-color-scheme: light)', color: '#f4f6f5' }, { media: '(prefers-color-scheme: dark)', color: '#121716' }] };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body><main>{children}</main></body>
    </html>
  );
}
