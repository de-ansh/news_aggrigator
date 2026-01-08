#!/bin/bash

echo "🌱 Seeding default sources..."
npm run seed

echo ""
echo "📡 Fetching articles from feeds..."
npm run fetch

echo ""
echo "🔄 Extracting article content..."
npm run extract

echo ""
echo "✅ Done! Articles should now appear in the frontend."
