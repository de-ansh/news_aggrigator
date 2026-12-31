import { prisma, disconnectPrisma } from '../lib/prisma.js';
import { extractPendingArticles, getStats } from '../services/feed-service.js';

async function extractAll() {
  const BATCH_SIZE = 200;
  
  let stats = await getStats();
  console.log(`Starting extraction of ${stats.pending} pending articles...\n`);
  
  let totalSuccess = 0;
  let totalFailed = 0;
  let batch = 1;
  
  while (stats.pending > 0) {
    console.log(`Batch ${batch}: Processing ${Math.min(BATCH_SIZE, stats.pending)} articles...`);
    
    const result = await extractPendingArticles(BATCH_SIZE, 100);
    totalSuccess += result.success;
    totalFailed += result.failed;
    
    console.log(`  ✓ ${result.success} success, ${result.failed} failed, ${result.deferred} deferred`);
    console.log(`  Total: ${totalSuccess} extracted, ${totalFailed} failed\n`);
    
    stats = await getStats();
    const due=await prisma.article.findFirst({where:{status:'pending',OR:[{nextTryAt:null},{nextTryAt:{lte:new Date()}}]},select:{id:true}});
    if(!due)break; // A queue of only deferred rows must not spin forever.
    batch++;
    
    // Small delay between batches
    await new Promise((r) => setTimeout(r, 1000));
  }
  
  console.log('─'.repeat(40));
  console.log(`Done! Extracted ${totalSuccess} articles, ${totalFailed} failed.`);
  console.log(`Final stats: ${stats.extracted} extracted, ${stats.failed} failed`);
}

extractAll()
  .catch(console.error)
  .finally(() => disconnectPrisma());
