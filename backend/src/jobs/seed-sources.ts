import { prisma, disconnectPrisma } from '../lib/prisma.js';

const ENGINEERING_BLOGS = [
  // Big Tech
  { title: 'Netflix Tech Blog', feedUrl: 'https://netflixtechblog.com/feed' },
  { title: 'Uber Engineering', feedUrl: 'https://www.uber.com/blog/engineering/rss/' },
  { title: 'Airbnb Tech', feedUrl: 'https://medium.com/feed/airbnb-engineering' },
  { title: 'Stripe Engineering', feedUrl: 'https://stripe.com/blog/feed.rss' },
  { title: 'Slack Engineering', feedUrl: 'https://slack.engineering/feed/' },
  { title: 'Spotify Engineering', feedUrl: 'https://engineering.atspotify.com/feed/' },
  { title: 'LinkedIn Engineering', feedUrl: 'https://engineering.linkedin.com/blog.rss' },
  { title: 'Dropbox Tech', feedUrl: 'https://dropbox.tech/feed' },
  { title: 'GitHub Engineering', feedUrl: 'https://github.blog/engineering.atom' },
  { title: 'Meta Engineering', feedUrl: 'https://engineering.fb.com/feed/' },
  { title: 'Google Developers', feedUrl: 'https://developers.googleblog.com/feeds/posts/default?alt=rss' },
  { title: 'AWS Architecture', feedUrl: 'https://aws.amazon.com/blogs/architecture/feed/' },
  { title: 'Microsoft DevBlogs', feedUrl: 'https://devblogs.microsoft.com/feed/' },
  { title: 'Cloudflare Blog', feedUrl: 'https://blog.cloudflare.com/rss/' },
  
  // Fintech & Trading
  { title: 'Robinhood Engineering', feedUrl: 'https://newsroom.aboutrobinhood.com/rss/' },
  { title: 'Square Engineering', feedUrl: 'https://developer.squareup.com/blog/rss.xml' },
  { title: 'Coinbase Blog', feedUrl: 'https://www.coinbase.com/blog/rss.xml' },
  
  // E-commerce & Retail
  { title: 'Shopify Engineering', feedUrl: 'https://shopify.engineering/blog.atom' },
  { title: 'Etsy Engineering', feedUrl: 'https://www.etsy.com/codeascraft/rss' },
  { title: 'Instacart Tech', feedUrl: 'https://tech.instacart.com/feed' },
  { title: 'DoorDash Engineering', feedUrl: 'https://doordash.engineering/feed/' },
  
  // Developer Tools
  { title: 'Vercel Blog', feedUrl: 'https://vercel.com/atom' },
  { title: 'Supabase Blog', feedUrl: 'https://supabase.com/blog/rss.xml' },
  { title: 'PlanetScale Blog', feedUrl: 'https://planetscale.com/blog/rss.xml' },
  { title: 'Railway Blog', feedUrl: 'https://blog.railway.app/rss.xml' },
  { title: 'Fly.io Blog', feedUrl: 'https://fly.io/blog/feed.xml' },
  { title: 'Render Blog', feedUrl: 'https://render.com/blog/feed.xml' },
  { title: 'Prisma Blog', feedUrl: 'https://www.prisma.io/blog/rss.xml' },
  { title: 'HashiCorp Blog', feedUrl: 'https://www.hashicorp.com/blog/feed.xml' },
  { title: 'DigitalOcean Blog', feedUrl: 'https://www.digitalocean.com/rss/blog.atom' },
  { title: 'Twilio Blog', feedUrl: 'https://www.twilio.com/blog/feed' },
  
  // Data & ML
  { title: 'OpenAI Blog', feedUrl: 'https://openai.com/blog/rss.xml' },
  { title: 'Anthropic Blog', feedUrl: 'https://www.anthropic.com/rss.xml' },
  { title: 'Hugging Face Blog', feedUrl: 'https://huggingface.co/blog/feed.xml' },
  { title: 'Databricks Blog', feedUrl: 'https://www.databricks.com/feed' },
  { title: 'Snowflake Blog', feedUrl: 'https://www.snowflake.com/feed/' },
  
  // Infrastructure
  { title: 'Docker Blog', feedUrl: 'https://www.docker.com/blog/feed/' },
  { title: 'Kubernetes Blog', feedUrl: 'https://kubernetes.io/feed.xml' },
  { title: 'CNCF Blog', feedUrl: 'https://www.cncf.io/blog/feed/' },
  { title: 'Grafana Blog', feedUrl: 'https://grafana.com/blog/index.xml' },
  { title: 'Datadog Blog', feedUrl: 'https://www.datadoghq.com/blog/index.xml' },
  
  // Security
  { title: 'Okta Developer', feedUrl: 'https://developer.okta.com/feed.xml' },
  { title: 'Auth0 Blog', feedUrl: 'https://auth0.com/blog/rss.xml' },
  { title: '1Password Blog', feedUrl: 'https://1password.com/blog/index.xml' },
  
  // Communication
  { title: 'Discord Engineering', feedUrl: 'https://discord.com/blog/rss.xml' },
  { title: 'Zoom Developer', feedUrl: 'https://medium.com/feed/zoom-developer-blog' },
  
  // Gaming & Entertainment
  { title: 'Riot Games Tech', feedUrl: 'https://technology.riotgames.com/feed' },
  { title: 'Epic Games Tech', feedUrl: 'https://www.unrealengine.com/rss?lang=en-US' },
  
  // Other Notable
  { title: 'Figma Engineering', feedUrl: 'https://www.figma.com/blog/feed/atom.xml' },
  { title: 'Notion Tech', feedUrl: 'https://www.notion.so/blog/topic/tech/rss' },
  { title: 'Canva Engineering', feedUrl: 'https://canvatechblog.com/feed' },
  { title: 'Atlassian Engineering', feedUrl: 'https://blog.developer.atlassian.com/feed/' },
  { title: 'MongoDB Blog', feedUrl: 'https://www.mongodb.com/blog/rss' },
  { title: 'Redis Blog', feedUrl: 'https://redis.com/blog/feed/' },
  { title: 'Elastic Blog', feedUrl: 'https://www.elastic.co/blog/feed' },
  
  // News & Aggregators
  { title: 'Hacker News', feedUrl: 'https://hnrss.org/frontpage' },
  { title: 'Lobsters', feedUrl: 'https://lobste.rs/rss' },
  { title: 'Dev.to', feedUrl: 'https://dev.to/feed' },
  { title: 'The Pragmatic Engineer', feedUrl: 'https://newsletter.pragmaticengineer.com/feed' },
  { title: 'ByteByteGo', feedUrl: 'https://blog.bytebytego.com/feed' },
  { title: 'Quastor', feedUrl: 'https://newsletter.quastor.org/feed' },
  { title: 'TLDR Newsletter', feedUrl: 'https://tldr.tech/rss' },
  { title: 'The Daily Diff', feedUrl: 'https://tdd.cat/rss.xml' },
];

async function seedSources() {
  console.log('Adding engineering blog sources...\n');
  
  let added = 0;
  let skipped = 0;
  
  for (const blog of ENGINEERING_BLOGS) {
    try {
      await prisma.source.create({
        data: {
          type: 'rss',
          title: blog.title,
          feedUrl: blog.feedUrl,
        },
      });
      console.log(`✓ Added: ${blog.title}`);
      added++;
    } catch {
      console.log(`- Skipped (exists): ${blog.title}`);
      skipped++;
    }
  }
  
  console.log(`\nDone. Added ${added} new sources, skipped ${skipped} existing.`);
  console.log('\nRun these to fetch articles:');
  console.log('  pnpm fetch');
  console.log('  pnpm extract');
}

seedSources()
  .catch(console.error)
  .finally(() => disconnectPrisma());
