import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleLanguage, classifyUnclassifiedArticles } from './language.js';
import { createTempDb } from '../test/temp-db.js';

const english='Last quarter I looked at the cost report and noticed something slightly embarrassing: most of our Lambda workloads were still running on x86_64. Nobody had decided that on purpose. We can use this information to improve the application and make the service more reliable.';
test('offline classifier distinguishes English prose from Latin and non-Latin languages',()=>{
 assert.equal(articleLanguage('Moving Lambda to Graviton without guesswork: an arm64 playbook',english),'eng');
 assert.equal(articleLanguage('What about Bob? The coding agent with governance baked in','Ryan chats with Neel Sundaresan about building enterprise-ready coding agents with security and governance from day one, why modernizing legacy languages requires more than just vibe coding, and how training junior engineers makes them more capable.'),'eng');
 assert.equal(articleLanguage('ESP-NETIF لماذا يهم ترتيب التهيئة في الواجهة الشبكية ليست سلكًا',english),'other');
 assert.equal(articleLanguage('A Python tutorial','هذا المقال على سبيل المثال يشرح كيفية استخدام البرامج وإنشاء التطبيقات الحديثة والتعامل مع قواعد البيانات في بيئة متطورة'),'other');
 assert.equal(articleLanguage('Python : une introduction','Construire une application en Python avec les meilleurs outils pour développer rapidement des services robustes. Voici comment utiliser les bibliothèques et les nouvelles fonctionnalités.'),'other');
 assert.equal(articleLanguage('Aplicaciones en Python','La programación en Python es una forma muy sencilla de aprender. En este artículo explicamos cómo utilizar las bibliotecas disponibles para mejorar las aplicaciones.'),'other');
 assert.equal(articleLanguage('Eine Anwendung in Python','Wenn Sie eine Anwendung mit Python erstellen möchten, können Sie die Bibliotheken verwenden, um den Code zu verbessern und die Daten sicher zu verarbeiten.'),'other');
 assert.notEqual(articleLanguage('Uma aplicação em Python','Como usar Python para desenvolver aplicações modernas. Neste artigo vamos explicar como construir uma aplicação com segurança e eficiência usando as ferramentas disponíveis.'),'eng');
 assert.equal(articleLanguage('日本語の開発者向けプログラミングとネットワークの解説です'),'other');
 assert.equal(articleLanguage('नया उदाहरण','यह एक उदाहरण है जो हमें बताता है कि हम सुरक्षित और विश्वसनीय अनुप्रयोगों को कैसे बना सकते हैं।'),'other');
});
test('technical terms and URLs do not masquerade as English; uncertain input stays unknown',()=>{
 assert.equal(articleLanguage('LLM SQL C++','https://example.test/english/the-best-guide-for-learning-python'),'und');
 assert.equal(articleLanguage('HTTP API','const result = await fetch(url)'),'und');
 assert.equal(articleLanguage('Walk a CNAME chain hop by hop in Python','https://example.test/x\n'+english),'eng');
 assert.equal(articleLanguage('The future of AI',''),'und' /* short without sufficient evidence is deliberately retained but hidden */);
});
test('backfill is bounded, latest first, and changes only metadata; manual rows and existing classified data untouched',async()=>{
 const {db,cleanup}=createTempDb();
 try{
  const source=await db.source.create({data:{title:'Mixed',feedUrl:'https://example.test/feed'}});
  const manual=await db.source.create({data:{title:'Manual',type:'manual',feedUrl:'manual:fixture'}});
  const newArticle=(title:string,body:string,publishedAt:number,sourceId=source.id,language:string|null=null)=>
   db.article.create({data:{sourceId,title,canonicalUrl:'https://example.test/'+encodeURIComponent(title),publishedAt:new Date(publishedAt),status:'extracted',language,content:{create:{plainText:body,cleanHtml:'<p>Preserved</p>'}}}});
  const newest=await newArticle('Modern engineering on Lambda',english,120);
  const foreign=await newArticle('مقال عن البرمجة','مقدمة حول بناء البرامج الحديثة وتطوير البرامج بشكل آمن',110);
  const older=await newArticle('Earlier English article',english,100);
  const own=await newArticle('Manually imported foreign text','Bonjour à toutes et à tous',130,manual.id);
  const classified=await newArticle('Already classified',english,140,source.id,'other');
  await db.userArticleState.create({data:{articleId:foreign.id,userEmail:'reader@example.test',isStarred:true,isRead:true,notes:'keep'}});
  assert.equal(await classifyUnclassifiedArticles(db,2),2);
  assert.equal((await db.article.findUniqueOrThrow({where:{id:newest.id}})).language,'eng');
  assert.equal((await db.article.findUniqueOrThrow({where:{id:foreign.id}})).language,'other');
  assert.equal((await db.article.findUniqueOrThrow({where:{id:older.id}})).language,null);
  assert.equal(await classifyUnclassifiedArticles(db,2),1);
  assert.equal(await classifyUnclassifiedArticles(db,2),0);
  assert.equal((await db.article.findUniqueOrThrow({where:{id:own.id}})).language,null);
  assert.equal((await db.article.findUniqueOrThrow({where:{id:classified.id}})).language,'other');
  assert.equal((await db.articleContent.findUniqueOrThrow({where:{articleId:foreign.id}})).cleanHtml,'<p>Preserved</p>');
  assert.equal((await db.userArticleState.findFirstOrThrow({where:{articleId:foreign.id}})).notes,'keep');
  assert.equal(await db.article.count(),5);
 }finally{await cleanup()}
});
