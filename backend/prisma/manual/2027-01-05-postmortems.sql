-- Dan Luu's list of public postmortems, one source per cause, under the Postmortems section.
INSERT OR IGNORE INTO "sources" ("type", "feed_url", "title", "section", "created_at") VALUES
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#config-errors', 'Postmortems: Config errors', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#hardwarepower-failures', 'Postmortems: Hardware and power', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#conflicts', 'Postmortems: Conflicts', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#time', 'Postmortems: Time', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#database', 'Postmortems: Database', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000),
  ('markdown-list', 'https://raw.githubusercontent.com/danluu/post-mortems/master/README.md#uncategorized', 'Postmortems: Other causes', 'Postmortems', CAST(strftime('%s','now') AS INTEGER) * 1000);
