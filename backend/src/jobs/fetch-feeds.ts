import { disconnectPrisma } from '../lib/prisma.js';
import { fetchAllFeeds } from '../services/feed-service.js';

console.log('Fetching feeds...\n');

fetchAllFeeds(true)
  .then(({ added, failed }) => console.log(`\nDone. ${added} new articles added, ${failed} feeds failed.`))
  .catch(console.error)
  .finally(async () => {
    await disconnectPrisma();
    process.exit(0); // rss-parser leaves sockets open after timeouts, which would keep the job alive
  });
