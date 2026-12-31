// Publisher metadata and links only; no mirrored article or ebook prose.
export const STUDY_SECTION = 'iHateReading · Study';
export const STUDY_ORIGIN = 'https://ihatereading.in';
export type StudyLink = {title:string;url:string;readHere?:boolean};
export type StudyGroup = {title:string;items:StudyLink[]};
export const studyGroups: StudyGroup[] = [
  {
    "title": "Article archive",
    "items": [
      {
        "title": "All 220 articles (publisher archive)",
        "url": "https://ihatereading.in/blog"
      },
      {
        "title": "Article archive · page 2",
        "url": "https://ihatereading.in/blog?page=2"
      },
      {
        "title": "Article archive · page 3",
        "url": "https://ihatereading.in/blog?page=3"
      },
      {
        "title": "Article archive · page 4",
        "url": "https://ihatereading.in/blog?page=4"
      },
      {
        "title": "Article archive · page 5",
        "url": "https://ihatereading.in/blog?page=5"
      },
      {
        "title": "Browse by topic",
        "url": "https://ihatereading.in/topics"
      },
      {
        "title": "Tutorial index",
        "url": "https://ihatereading.in/tutorials"
      },
      {
        "title": "Magazine",
        "url": "https://ihatereading.in/magazine"
      },
      {
        "title": "Explore third-party reading",
        "url": "https://ihatereading.in/explore"
      },
      {
        "title": "Public RSS (publisher feed)",
        "url": "https://ihatereading.in/rss.xml"
      }
    ]
  },
  {
    "title": "Latest articles (50 indexed links)",
    "items": [
      {
        "url": "https://ihatereading.in/blogs/rag-architectures-explained-naive-hybrid-graphrag-agentic-multi-hop",
        "title": "RAG Architectures Explained: 8 Patterns Every AI Engineer Should Know (With Diagrams)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/forward-deployed-engineer-how-to-become-one",
        "title": "How to Become a Forward Deployed Engineer in 2027: Skills, Projects, Pay and a 12-Month Plan",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/claude-code-seo-the-test-suite-your-workflow-is-missing",
        "title": "Claude Code SEO: The Test Suite Your Workflow Is Missing",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/saas-directories-2027-get-free-users",
        "title": "600+ SaaS Directories to Get Your First Users in 2027 (Top 100 by DR, Free and Paid)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/fine-tune-small-llm-locally-mac-windows-nvidia",
        "title": "How to Fine-Tune a Small LLM Locally: Mac M1, Apple Silicon, Windows and NVIDIA",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/curated-tool-collections-for-developers-designers-founders",
        "title": "91 Curated Tool Lists for Developers, Designers and Founders",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/best-free-figma-ui-kits-and-design-systems-2026",
        "title": "Best Free Figma UI Kits and Design Systems in 2026",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/how-to-read-the-search-console-ai-report",
        "title": "How to Read the Search Console AI Report",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/good-seo-is-good-geo",
        "title": "Good SEO Is Good GEO",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/aeo-geo-explained",
        "title": "AEO GEO Explained",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/open-source-github-projects-to-turn-into-a-business",
        "title": "40 Open-Source GitHub Projects You Can Turn Into a Business (And What to Charge)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/build-a-cms-for-creators-that-posts-for-you-crm-mcp-scheduler",
        "title": "Build a CMS for Creators That Posts for You",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/llms-txt-guide-how-to-write-llms-txt-for-ai-search",
        "title": "llms.txt Guide: How to Write One for Your Site and What It Can Do",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/prompt-caching-explained-cut-llm-api-costs-anthropic-openai",
        "title": "Prompt Caching Explained: Cut LLM API Costs on Anthropic and OpenAI",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/developer-tools-collections-curated-directories-for-humans-and-ai-agents",
        "title": "Developer Tools Collections: 71 Curated Directories for Humans and AI Agents (2026)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/itqlick-alternatives-software-buyer-directories-pricing-reviews",
        "title": "ITQlick Alternatives: 7 Sites to Compare Business Software",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/how-to-learn-blockchain-development-roadmap-foundry-hardhat",
        "title": "How to Learn Blockchain Development: A 12-Week Roadmap",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/hono-best-practices-routes-validation-errors-tests",
        "title": "Hono Best Practices: Routes, Validation, Errors and Tests",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/programmatic-seo-how-to-do-it-properly-without-getting-flagged",
        "title": "Programmatic SEO: How to Do It Properly Without Getting Flagged as Spam",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/payments-for-ai-agents-startups-protocols-x402-stripe-compared",
        "title": "Payments for AI Agents: The Startups, Protocols and Rails Compared",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/ai-agent-sandbox-directory",
        "title": "AI Agent Sandbox Directory: 180+ Cloud Sandboxes, Agent VMs and GPU Providers Ranked by Price",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/llm-api-providers-openrouter-alternatives",
        "title": "Top LLM API Providers Directory: 100+ OpenRouter Alternatives, Free LLM API Keys and AI Gateways Compared",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/moengage-vs-webengage-vs-clevertap-lifecycle-marketing-subscription-business",
        "title": "MoEngage vs WebEngage vs CleverTap for a Subscription Business: How to Choose",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/best-software-discovery-platforms-for-businesses-2026",
        "title": "10 Best Software Discovery Platforms for Businesses in 2026 (and a 20-Minute Shortlist Method)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/best-web-search-api-for-llm-and-ai-agents",
        "title": "Best Web Search API for LLMs and AI Agents: 14 Paid Picks, 20 Free Options and the Hono Agent I Run Myself",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/build-google-ai-overview-api-hono-openrouter",
        "title": "Build a Google AI Overview API with Hono and OpenRouter (and Watch What Google's AI Says About Your Keywords)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/design-tokens-explained-colors-spacing-typography-style-dictionary",
        "title": "Design Tokens Explained: Colors, Spacing and Type with Style Dictionary",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/best-open-source-design-systems-for-developers",
        "title": "12 Open-Source Design Systems and UI Libraries for Developers",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/build-ai-search-visibility-tracker-prompts-citations-share-of-voice",
        "title": "Build an AI Search Visibility Tracker: Prompts, Citations and Share of Voice, With Code",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/build-saas-without-designer-weekend-checklist",
        "title": "How to Design a SaaS Without a Designer: A 7-Step Weekend Checklist",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/figma-mcp-connect-design-files-to-claude-code",
        "title": "Figma MCP: Connect Design Files to Claude Code, Step by Step",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/harness-engineering-ai-coding-agents-guide",
        "title": "AI Coding Isn't the Hard Part Anymore. Harness Engineering Is.",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/we-grew-content-platform-5x-ai-search-visibility-saas-founder-playbook",
        "title": "We Grew Our Content Platform ~5x in 2 Months Experimenting With AI Search. Here's the Full SaaS Founder Playbook.",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/framer-vs-webflow-for-saas-websites-pricing-limits",
        "title": "Framer vs Webflow for SaaS Websites: Pricing, Limits and Who Should Pick Which",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/top-35-email-apis-services-for-developers",
        "title": "Top 40+ Email APIs and Services for Developers (Updated 2026)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/hyperframes-vs-remotion-make-videos-from-html-with-claude-code",
        "title": "HyperFrames vs Remotion: Which Makes Better Videos from HTML with Claude Code?",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/how-databases-work-internally-small-open-source-databases",
        "title": "How Databases Work Internally: 15 Small Open-Source Databases to Learn From, with Projects",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/what-is-a-code-knowledge-graph-graphify-explained-with-a-city-map",
        "title": "What Is a Code Knowledge Graph? Graphify Explained with a City Map",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/system-design-in-6-points-explained-with-a-chai-stall",
        "title": "System Design in 6 Points, Explained with a Chai Stall That Went Viral",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/what-is-an-ai-agent-sandbox-open-source-and-paid-options-compared-gpu-pricing",
        "title": "What Is an AI Agent Sandbox? How to Use One, and Every Open-Source and Paid Option Compared (GPU Pricing Included)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/dodo-payments-vs-polar-vs-stripe-fees-merchant-of-record-and-open-source-alternatives",
        "title": "Dodo Payments vs Polar vs Stripe: Fees, Merchant of Record and Which to Pick",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/vercel-vs-cloudflare-vs-self-hosted-nextjs-pricing-limits-alternatives",
        "title": "Vercel vs Cloudflare vs Self-Hosted for Next.js: Pricing, Limits and Open-Source Alternatives",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/graph-engineering-ai-agents-multi-agent-systems-loops-workflows-2026",
        "title": "Graph Engineering for AI Agents: Multi-Agent Systems, Loops and Workflows Explained (2026)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/ai-hair-analysis-hair-test-quiz-funnel-data-build-2026",
        "title": "AI Hair Analysis: The Data Behind a Hair Test Quiz Funnel (and How to Build One in 2026)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/github-repository-analysis-agent-deepwiki-hono-openrouter",
        "title": "GitHub Repository Analysis & Explainer Agent: DeepWiki Explained, and How to Build Your Own with Hono and OpenRouter",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/social-media-posting-automation-free-tools-apis-2026",
        "title": "Social Media Posting Automation: Free Tools & APIs (2026)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/storage-sdks-cloud-storage-saas-builders-uploadthing-alternatives",
        "title": "Storage SDKs and Cloud Storage for SaaS Builders: Why I Use UploadThing, and 40+ Free and Open-Source Alternatives",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/apis-are-the-new-storefront-why-every-ai-agent-needs-them-and-30-composio-and-nango-alternatives-compared",
        "title": "APIs Are the New Storefront: Why Every AI Agent Needs Them, and 30+ Composio and Nango Alternatives Compared",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/how-to-estimate-what-your-saas-will-cost-to-run-before-the-bill-surprises-you",
        "title": "How to Estimate What Your SaaS Will Cost to Run (Before the Bill Surprises You)",
        "readHere": true
      },
      {
        "url": "https://ihatereading.in/blogs/claude-code-skills-directory-every-official-skill-repo-from-react-to-rust",
        "title": "Claude Code Skills Directory: Every Official Skill Repo I Use, From React to Rust",
        "readHere": true
      }
    ]
  },
  {
    "title": "Hands-on tutorials",
    "items": [
      {
        "title": "Engineering decision log",
        "url": "https://ihatereading.in/tutorials/engineering-decision-log-technical-judgment",
        "readHere": true
      },
      {
        "title": "Agent unit economics",
        "url": "https://ihatereading.in/tutorials/ai-agent-unit-economics-cost-per-task",
        "readHere": true
      },
      {
        "title": "Reproduce ML research with multiple seeds",
        "url": "https://ihatereading.in/tutorials/reproduce-ml-paper-results-seeds-variance",
        "readHere": true
      },
      {
        "title": "Count dense and MoE parameters",
        "url": "https://ihatereading.in/tutorials/count-llm-parameters-from-config-json",
        "readHere": true
      },
      {
        "title": "Prompt injection test and configuration checker",
        "url": "https://ihatereading.in/tutorials/lethal-trifecta-prompt-injection-agent-security",
        "readHere": true
      },
      {
        "title": "ZeRO training memory calculator",
        "url": "https://ihatereading.in/tutorials/llm-training-memory-zero-stages-calculator",
        "readHere": true
      },
      {
        "title": "Voice agent latency budget",
        "url": "https://ihatereading.in/tutorials/sub-second-voice-agent-latency-budget",
        "readHere": true
      },
      {
        "title": "GPU roofline model",
        "url": "https://ihatereading.in/tutorials/roofline-model-gpu-performance-cpu-experiment",
        "readHere": true
      },
      {
        "title": "KV cache benchmark",
        "url": "https://ihatereading.in/tutorials/kv-cache-explained-python-benchmark",
        "readHere": true
      },
      {
        "title": "Agent loop with limits",
        "url": "https://ihatereading.in/tutorials/build-an-ai-agent-loop-with-step-and-token-limits",
        "readHere": true
      },
      {
        "title": "Autograd from scratch",
        "url": "https://ihatereading.in/tutorials/build-autograd-from-scratch-python-micrograd",
        "readHere": true
      },
      {
        "title": "Rust ownership and borrowing",
        "url": "https://ihatereading.in/tutorials/rust-ownership-and-borrowing-explained",
        "readHere": true
      },
      {
        "title": "Hono best practices",
        "url": "https://ihatereading.in/tutorials/hono-v5-best-practices",
        "readHere": true
      },
      {
        "title": "Install Hono",
        "url": "https://ihatereading.in/tutorials/how-to-install-hono",
        "readHere": true
      },
      {
        "title": "Hono routes and middleware",
        "url": "https://ihatereading.in/tutorials/what-is-hono-how-to-use-it",
        "readHere": true
      },
      {
        "title": "Cargo best practices",
        "url": "https://ihatereading.in/tutorials/cargo-best-practices",
        "readHere": true
      },
      {
        "title": "Install Rust",
        "url": "https://ihatereading.in/tutorials/install-rust-with-rustup",
        "readHere": true
      },
      {
        "title": "Tokio async Rust",
        "url": "https://ihatereading.in/tutorials/tokio-async-rust-tutorial",
        "readHere": true
      },
      {
        "title": "Axum and Tower middleware",
        "url": "https://ihatereading.in/tutorials/axum-tower-middleware-benchmark",
        "readHere": true
      },
      {
        "title": "Python asyncio and uvloop",
        "url": "https://ihatereading.in/tutorials/python-asyncio-uvloop-concurrency-memory",
        "readHere": true
      },
      {
        "title": "Expo development builds",
        "url": "https://ihatereading.in/tutorials/expo-go-vs-development-build",
        "readHere": true
      },
      {
        "title": "Remotion Lambda video pipeline",
        "url": "https://ihatereading.in/tutorials/remotion-lambda-render-youtube-pipeline",
        "readHere": true
      }
    ]
  },
  {
    "title": "Learning roadmaps",
    "items": [
      {
        "title": "All 11 roadmaps and lesson links",
        "url": "https://ihatereading.in/roadmaps"
      },
      {
        "title": "AI agent development",
        "url": "https://ihatereading.in/roadmap/ai-agent-development"
      },
      {
        "title": "Go",
        "url": "https://ihatereading.in/roadmap/go-development"
      },
      {
        "title": "JavaScript",
        "url": "https://ihatereading.in/roadmap/javascript-development"
      },
      {
        "title": "Python",
        "url": "https://ihatereading.in/roadmap/python-development"
      },
      {
        "title": "Rust",
        "url": "https://ihatereading.in/roadmap/rust-development"
      },
      {
        "title": "Mobile app development",
        "url": "https://ihatereading.in/roadmap/vibe-coding-mobile-app-development"
      }
    ]
  },
  {
    "title": "Sandboxing ebook",
    "items": [
      {
        "title": "Open book in browser",
        "url": "https://ihatereading.in/ebooks/sandboxes"
      },
      {
        "title": "1. How a Program Actually Runs",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/how-a-program-actually-runs.md"
      },
      {
        "title": "2. Linux Essentials for Sandboxing",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/linux-essentials-for-sandboxing.md"
      },
      {
        "title": "3. Memory & Virtual Memory",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/memory-and-virtual-memory.md"
      },
      {
        "title": "4. Permissions & Linux Security",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/permissions-and-linux-security.md"
      },
      {
        "title": "5. The Kernel and System Calls",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/the-kernel-and-system-calls.md"
      },
      {
        "title": "6. Processes, Isolation & Containers",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/processes-isolation-and-containers.md"
      },
      {
        "title": "7. Container Images & Filesystems",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/container-images-and-filesystems.md"
      },
      {
        "title": "8. Networking & Egress Control",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/container-networking-and-egress-control.md"
      },
      {
        "title": "9. Virtual Machines, KVM & MicroVMs",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/vms-kvm-and-microvms.md"
      },
      {
        "title": "10. User-Space Kernels: gVisor & the Sentry",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/user-space-kernels-gvisor.md"
      },
      {
        "title": "11. Other Sandboxes: Kata, Wasm & V8 Isolates",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/other-sandboxes-kata-wasm-v8-isolates.md"
      },
      {
        "title": "12. Real-World AI Agent Sandboxes",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/real-world-ai-agent-sandboxes.md"
      },
      {
        "title": "13. Build a Sandbox Runner with Docker",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/build-a-sandbox-runner-with-docker.md"
      },
      {
        "title": "14. Build on Firecracker",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/build-on-firecracker.md"
      },
      {
        "title": "15. Hook It to an Agent: Tools & MCP",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/hook-it-to-an-agent-tools-and-mcp.md"
      },
      {
        "title": "16. Hardening & Real Escapes",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/security-hardening-and-real-escapes.md"
      },
      {
        "title": "17. Running It in Production",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/running-it-in-production.md"
      },
      {
        "title": "18. Capstone: A Coding Agent with Its Own Sandbox",
        "url": "https://ihatereading.in/ebooks-md/sandboxes/capstone-a-coding-agent-with-its-own-sandbox.md"
      }
    ]
  },
  {
    "title": "Python ebook",
    "items": [
      {
        "title": "Open book in browser",
        "url": "https://ihatereading.in/ebooks/python"
      },
      {
        "title": "1. What Python Is & How It Runs",
        "url": "https://ihatereading.in/ebooks-md/python/what-python-is-and-how-it-runs.md"
      },
      {
        "title": "2. Your Setup: uv, Environments & the REPL",
        "url": "https://ihatereading.in/ebooks-md/python/setup-uv-virtual-environments-and-the-repl.md"
      },
      {
        "title": "3. Names, Objects & Mutability",
        "url": "https://ihatereading.in/ebooks-md/python/names-objects-and-mutability.md"
      },
      {
        "title": "4. Numbers, Strings & Text",
        "url": "https://ihatereading.in/ebooks-md/python/numbers-strings-and-text.md"
      },
      {
        "title": "5. Control Flow, Truthiness & match",
        "url": "https://ihatereading.in/ebooks-md/python/control-flow-truthiness-and-match.md"
      },
      {
        "title": "6. Lists, Dicts, Sets & Comprehensions",
        "url": "https://ihatereading.in/ebooks-md/python/lists-tuples-dicts-sets-and-comprehensions.md"
      },
      {
        "title": "7. Functions, Scope & Closures",
        "url": "https://ihatereading.in/ebooks-md/python/functions-scope-and-closures.md"
      },
      {
        "title": "8. Iterators, Generators & itertools",
        "url": "https://ihatereading.in/ebooks-md/python/iterators-generators-and-itertools.md"
      },
      {
        "title": "9. Classes, Dataclasses & Dunder Methods",
        "url": "https://ihatereading.in/ebooks-md/python/classes-dataclasses-and-dunder-methods.md"
      },
      {
        "title": "10. Exceptions & Context Managers",
        "url": "https://ihatereading.in/ebooks-md/python/exceptions-and-context-managers.md"
      },
      {
        "title": "11. Modules, Packages & Imports",
        "url": "https://ihatereading.in/ebooks-md/python/modules-packages-and-imports.md"
      },
      {
        "title": "12. Files, JSON, CSV & SQLite",
        "url": "https://ihatereading.in/ebooks-md/python/files-json-csv-and-sqlite.md"
      },
      {
        "title": "13. Decorators & Functional Tools",
        "url": "https://ihatereading.in/ebooks-md/python/decorators-and-functional-tools.md"
      },
      {
        "title": "14. Type Hints & mypy",
        "url": "https://ihatereading.in/ebooks-md/python/type-hints-and-mypy.md"
      },
      {
        "title": "15. Inside CPython: Bytecode & Memory",
        "url": "https://ihatereading.in/ebooks-md/python/inside-cpython-bytecode-reference-counting-and-memory.md"
      },
      {
        "title": "16. Threads, the GIL, Processes & Free Threading",
        "url": "https://ihatereading.in/ebooks-md/python/threads-the-gil-processes-and-free-threaded-python.md"
      },
      {
        "title": "17. asyncio",
        "url": "https://ihatereading.in/ebooks-md/python/asyncio.md"
      },
      {
        "title": "18. pytest, ruff & Packaging",
        "url": "https://ihatereading.in/ebooks-md/python/testing-with-pytest-ruff-and-packaging.md"
      },
      {
        "title": "19. The Ecosystem",
        "url": "https://ihatereading.in/ebooks-md/python/ecosystem-fastapi-httpx-pydantic-numpy-and-pandas.md"
      },
      {
        "title": "20. Capstone: Ship digest",
        "url": "https://ihatereading.in/ebooks-md/python/capstone-ship-digest-and-20-interview-questions.md"
      }
    ]
  },
  {
    "title": "Go ebook",
    "items": [
      {
        "title": "Open book in browser",
        "url": "https://ihatereading.in/ebooks/go"
      },
      {
        "title": "1. What Go Is & Why It Exists",
        "url": "https://ihatereading.in/ebooks-md/go/what-go-is-and-why-it-exists.md"
      },
      {
        "title": "2. Setup: The go Command & Modules",
        "url": "https://ihatereading.in/ebooks-md/go/setup-the-go-command-modules-and-tools.md"
      },
      {
        "title": "3. Variables, Types & Zero Values",
        "url": "https://ihatereading.in/ebooks-md/go/variables-types-constants-and-zero-values.md"
      },
      {
        "title": "4. Functions, Control Flow & defer",
        "url": "https://ihatereading.in/ebooks-md/go/functions-control-flow-and-defer.md"
      },
      {
        "title": "5. Arrays, Slices & Maps",
        "url": "https://ihatereading.in/ebooks-md/go/arrays-slices-and-maps.md"
      },
      {
        "title": "6. Strings, Bytes & Runes",
        "url": "https://ihatereading.in/ebooks-md/go/strings-bytes-and-runes.md"
      },
      {
        "title": "7. Structs, Methods & Pointers",
        "url": "https://ihatereading.in/ebooks-md/go/structs-methods-and-pointers.md"
      },
      {
        "title": "8. Interfaces",
        "url": "https://ihatereading.in/ebooks-md/go/interfaces.md"
      },
      {
        "title": "9. Errors, Panic & Recover",
        "url": "https://ihatereading.in/ebooks-md/go/errors-panic-and-recover.md"
      },
      {
        "title": "10. Generics",
        "url": "https://ihatereading.in/ebooks-md/go/generics.md"
      },
      {
        "title": "11. Packages, Modules & Layout",
        "url": "https://ihatereading.in/ebooks-md/go/packages-modules-and-layout.md"
      },
      {
        "title": "12. Testing, Benchmarks & Fuzzing",
        "url": "https://ihatereading.in/ebooks-md/go/testing-benchmarks-and-fuzzing.md"
      },
      {
        "title": "13. Files & JSON",
        "url": "https://ihatereading.in/ebooks-md/go/files-and-json.md"
      },
      {
        "title": "14. Goroutines & the Scheduler",
        "url": "https://ihatereading.in/ebooks-md/go/goroutines-and-the-scheduler.md"
      },
      {
        "title": "15. Channels & select",
        "url": "https://ihatereading.in/ebooks-md/go/channels-and-select.md"
      },
      {
        "title": "16. sync, Races & context",
        "url": "https://ihatereading.in/ebooks-md/go/sync-the-race-detector-and-context.md"
      },
      {
        "title": "17. Concurrency Patterns",
        "url": "https://ihatereading.in/ebooks-md/go/concurrency-patterns.md"
      },
      {
        "title": "18. HTTP Servers & Clients",
        "url": "https://ihatereading.in/ebooks-md/go/net-http-servers-and-clients.md"
      },
      {
        "title": "19. Memory, GC & pprof",
        "url": "https://ihatereading.in/ebooks-md/go/escape-analysis-the-gc-and-pprof.md"
      },
      {
        "title": "20. Capstone: pulse 1.0",
        "url": "https://ihatereading.in/ebooks-md/go/capstone-pulse-1-0-and-20-interview-questions.md"
      }
    ]
  },
  {
    "title": "Rust ebook",
    "items": [
      {
        "title": "Open book in browser",
        "url": "https://ihatereading.in/ebooks/rust"
      },
      {
        "title": "1. Why Rust Exists",
        "url": "https://ihatereading.in/ebooks-md/rust/why-rust-exists.md"
      },
      {
        "title": "2. Setup: rustup, Cargo & Compiler Errors",
        "url": "https://ihatereading.in/ebooks-md/rust/setup-rustup-cargo-and-reading-compiler-errors.md"
      },
      {
        "title": "3. Variables, Mutability & Types",
        "url": "https://ihatereading.in/ebooks-md/rust/variables-mutability-and-types.md"
      },
      {
        "title": "4. Functions, Control Flow & Expressions",
        "url": "https://ihatereading.in/ebooks-md/rust/functions-control-flow-and-expressions.md"
      },
      {
        "title": "5. Memory 101: The Stack & the Heap",
        "url": "https://ihatereading.in/ebooks-md/rust/memory-101-the-stack-and-the-heap.md"
      },
      {
        "title": "6. Ownership & Moves",
        "url": "https://ihatereading.in/ebooks-md/rust/ownership-and-moves.md"
      },
      {
        "title": "7. Borrowing, References & Slices",
        "url": "https://ihatereading.in/ebooks-md/rust/borrowing-references-and-slices.md"
      },
      {
        "title": "8. Lifetimes",
        "url": "https://ihatereading.in/ebooks-md/rust/lifetimes.md"
      },
      {
        "title": "9. Structs, Enums & Pattern Matching",
        "url": "https://ihatereading.in/ebooks-md/rust/structs-enums-and-pattern-matching.md"
      },
      {
        "title": "10. Error Handling",
        "url": "https://ihatereading.in/ebooks-md/rust/error-handling-panic-result-and.md"
      },
      {
        "title": "11. Collections: Vec, HashMap, String & Friends",
        "url": "https://ihatereading.in/ebooks-md/rust/collections-vec-hashmap-string-and-friends.md"
      },
      {
        "title": "12. Traits & Generics",
        "url": "https://ihatereading.in/ebooks-md/rust/traits-and-generics.md"
      },
      {
        "title": "13. Closures & Iterators",
        "url": "https://ihatereading.in/ebooks-md/rust/closures-and-iterators.md"
      },
      {
        "title": "14. Smart Pointers",
        "url": "https://ihatereading.in/ebooks-md/rust/smart-pointers-box-rc-refcell-and-weak.md"
      },
      {
        "title": "15. Fearless Concurrency",
        "url": "https://ihatereading.in/ebooks-md/rust/threads-send-sync-and-channels.md"
      },
      {
        "title": "16. Async Rust with Tokio",
        "url": "https://ihatereading.in/ebooks-md/rust/async-rust-with-tokio.md"
      },
      {
        "title": "17. Modules, Crates, Workspaces & Testing",
        "url": "https://ihatereading.in/ebooks-md/rust/modules-crates-workspaces-and-testing.md"
      },
      {
        "title": "18. Advanced: Unsafe, FFI & Macros",
        "url": "https://ihatereading.in/ebooks-md/rust/advanced-unsafe-ffi-and-macros.md"
      },
      {
        "title": "19. The Ecosystem",
        "url": "https://ihatereading.in/ebooks-md/rust/ecosystem-serde-axum-clap-tracing-and-webassembly.md"
      },
      {
        "title": "20. Capstone: Ship tinykv",
        "url": "https://ihatereading.in/ebooks-md/rust/capstone-ship-tinykv-and-20-interview-questions.md"
      }
    ]
  },
  {
    "title": "JavaScript ebook",
    "items": [
      {
        "title": "Open book in browser",
        "url": "https://ihatereading.in/ebooks/javascript"
      },
      {
        "title": "1. What JavaScript Is and Where It Runs",
        "url": "https://ihatereading.in/ebooks-md/javascript/what-javascript-is-and-where-it-runs.md"
      },
      {
        "title": "2. Your Setup: Node.js, the Console and npm",
        "url": "https://ihatereading.in/ebooks-md/javascript/your-setup-node-js-the-console-npm-and-devtools.md"
      },
      {
        "title": "3. Values, Types & Variables",
        "url": "https://ihatereading.in/ebooks-md/javascript/values-types-and-variables.md"
      },
      {
        "title": "4. Operators, Coercion & Equality",
        "url": "https://ihatereading.in/ebooks-md/javascript/operators-coercion-and-equality.md"
      },
      {
        "title": "5. Control Flow: Conditions & Loops",
        "url": "https://ihatereading.in/ebooks-md/javascript/control-flow-conditions-and-loops.md"
      },
      {
        "title": "6. Functions",
        "url": "https://ihatereading.in/ebooks-md/javascript/functions.md"
      },
      {
        "title": "7. Scope, Hoisting & Closures",
        "url": "https://ihatereading.in/ebooks-md/javascript/scope-hoisting-and-closures.md"
      },
      {
        "title": "8. Objects & this",
        "url": "https://ihatereading.in/ebooks-md/javascript/objects-and-this.md"
      },
      {
        "title": "9. Arrays & Iteration",
        "url": "https://ihatereading.in/ebooks-md/javascript/arrays-and-iteration.md"
      },
      {
        "title": "10. Prototypes & Classes",
        "url": "https://ihatereading.in/ebooks-md/javascript/prototypes-and-classes.md"
      },
      {
        "title": "11. Strings, Dates, JSON & Regular Expressions",
        "url": "https://ihatereading.in/ebooks-md/javascript/strings-dates-json-and-regular-expressions.md"
      },
      {
        "title": "12. The Event Loop",
        "url": "https://ihatereading.in/ebooks-md/javascript/the-event-loop.md"
      },
      {
        "title": "13. Callbacks, Promises & async/await",
        "url": "https://ihatereading.in/ebooks-md/javascript/callbacks-promises-and-async-await.md"
      },
      {
        "title": "14. Modules, npm & Bundlers",
        "url": "https://ihatereading.in/ebooks-md/javascript/modules-npm-and-bundlers.md"
      },
      {
        "title": "15. Errors, Debugging & Testing",
        "url": "https://ihatereading.in/ebooks-md/javascript/errors-debugging-and-testing.md"
      },
      {
        "title": "16. Inside the Engine: V8, JIT & Memory",
        "url": "https://ihatereading.in/ebooks-md/javascript/inside-the-engine-v8-jit-and-memory.md"
      },
      {
        "title": "17. TypeScript: Types on Top of JavaScript",
        "url": "https://ihatereading.in/ebooks-md/javascript/typescript-types-on-top-of-javascript.md"
      },
      {
        "title": "18. JavaScript in the Browser",
        "url": "https://ihatereading.in/ebooks-md/javascript/the-browser-dom-events-and-web-security.md"
      },
      {
        "title": "19. Node.js: Files, Streams, Servers & Workers",
        "url": "https://ihatereading.in/ebooks-md/javascript/node-js-files-streams-servers-and-workers.md"
      },
      {
        "title": "20. Capstone: Ship readlist",
        "url": "https://ihatereading.in/ebooks-md/javascript/capstone-ship-readlist-and-20-interview-questions.md"
      }
    ]
  },
  {
    "title": "AI and agent tools",
    "items": [
      {
        "title": "AI Coding Tools: IDEs, CLI Agents and Vibe Coding App",
        "url": "https://ihatereading.in/ai-coding-tools"
      },
      {
        "title": "MCP Servers Directory: 44 Model Context Protocol Servers",
        "url": "https://ihatereading.in/mcp-servers"
      },
      {
        "title": "AI Agent Sandboxes: 137 Providers Compared by Price",
        "url": "https://ihatereading.in/ai-agent-sandboxes"
      },
      {
        "title": "Agent Frameworks: LangGraph, CrewAI, OpenAI Agents SDK",
        "url": "https://ihatereading.in/agent-frameworks"
      },
      {
        "title": "Local LLM Tools: Ollama, LM Studio, llama.cpp",
        "url": "https://ihatereading.in/local-llm-tools"
      },
      {
        "title": "LLM Observability and Evals: Langfuse, LangSmith, Phoenix",
        "url": "https://ihatereading.in/llm-observability-evals"
      },
      {
        "title": "Voice Agents: Vapi, Retell, LiveKit",
        "url": "https://ihatereading.in/voice-agents"
      },
      {
        "title": "Browser Agents: Browser Use, Stagehand, Browserbase",
        "url": "https://ihatereading.in/browser-agents"
      }
    ]
  },
  {
    "title": "Agent development skills",
    "items": [
      {
        "title": "Claude Code Skills Directory: Official and Community Skill",
        "url": "https://ihatereading.in/claude-code-skills"
      },
      {
        "title": "Claude for Video Editors: Code-to-Video Tools and Skills",
        "url": "https://ihatereading.in/claude-for-video-editors"
      },
      {
        "title": "ihatereading.in",
        "url": "https://ihatereading.in/cursor-rules"
      },
      {
        "title": "Skills for Website Design: Claude Code UI and Frontend",
        "url": "https://ihatereading.in/skills-for-website-design"
      },
      {
        "title": "Skills for SEO: Claude Code Marketing and Audit Skills",
        "url": "https://ihatereading.in/skills-for-seo"
      },
      {
        "title": "Skills for Testing Apps: Web and Mobile Testing Skills",
        "url": "https://ihatereading.in/skills-for-testing-apps"
      },
      {
        "title": "Skills for Images: Claude Code Image Generation and Editing",
        "url": "https://ihatereading.in/skills-for-images"
      }
    ]
  },
  {
    "title": "Design resources",
    "items": [
      {
        "title": "Design Inspiration Websites: Mobbin, Godly",
        "url": "https://ihatereading.in/design-inspiration-websites"
      },
      {
        "title": "Font libraries and type foundries: 51 sources Compared",
        "url": "https://ihatereading.in/font-libraries-foundries"
      },
      {
        "title": "Free and paid stock photo and video sites: 44 sites Compared",
        "url": "https://ihatereading.in/stock-photo-video-sites"
      },
      {
        "title": "Illustration, 3D and vector asset libraries",
        "url": "https://ihatereading.in/illustration-3d-asset-libraries"
      },
      {
        "title": "Mockup generators: 42 tools Compared | iHateReading",
        "url": "https://ihatereading.in/mockup-generators"
      },
      {
        "title": "UI kits and Figma community libraries",
        "url": "https://ihatereading.in/ui-kits-figma-libraries"
      },
      {
        "title": "Colour tools and palette generators: 49 tools Compared",
        "url": "https://ihatereading.in/colour-tools"
      },
      {
        "title": "Design and prototyping tools: 44 tools Compared",
        "url": "https://ihatereading.in/design-prototyping-tools"
      },
      {
        "title": "AI design and UI generators: 47 tools Compared",
        "url": "https://ihatereading.in/ai-design-ui-generators"
      }
    ]
  },
  {
    "title": "API collections",
    "items": [
      {
        "title": "LLM API Providers: OpenRouter Alternatives",
        "url": "https://ihatereading.in/llm-api-providers"
      },
      {
        "title": "Social Media Posting APIs: Schedule and Publish to Every",
        "url": "https://ihatereading.in/social-media-posting-apis"
      },
      {
        "title": "Email API Providers: 40+ Compared by Job and Best Use",
        "url": "https://ihatereading.in/email-api-providers"
      },
      {
        "title": "Web Scrape APIs: Scrapers, Crawlers",
        "url": "https://ihatereading.in/web-scrape-apis"
      },
      {
        "title": "Payment APIs: Stripe, Dodo Payments, Polar",
        "url": "https://ihatereading.in/payment-apis"
      },
      {
        "title": "WhatsApp and SMS APIs: Twilio, Vonage, Infobip, Gupshup",
        "url": "https://ihatereading.in/whatsapp-sms-apis"
      },
      {
        "title": "Speech-to-Text and Text-to-Speech APIs: Deepgram",
        "url": "https://ihatereading.in/speech-to-text-tts-apis"
      },
      {
        "title": "OCR and Document Parsing APIs: Textract, Document AI",
        "url": "https://ihatereading.in/ocr-document-apis"
      },
      {
        "title": "Search APIs: Tavily, Exa, Brave, Algolia",
        "url": "https://ihatereading.in/search-apis"
      }
    ]
  },
  {
    "title": "UI and frontend",
    "items": [
      {
        "title": "UI Component Libraries: 43 React, Vue",
        "url": "https://ihatereading.in/ui-component-libraries"
      },
      {
        "title": "Icon Libraries: Lucide, Phosphor, Tabler, Heroicons and More",
        "url": "https://ihatereading.in/icon-libraries"
      },
      {
        "title": "Frontend Frameworks: React, Svelte, Astro",
        "url": "https://ihatereading.in/frontend-frameworks"
      },
      {
        "title": "Headless CMS: Sanity, Strapi, Payload",
        "url": "https://ihatereading.in/headless-cms"
      },
      {
        "title": "Animation Libraries: GSAP, Motion, Lottie, Rive",
        "url": "https://ihatereading.in/animation-libraries"
      },
      {
        "title": "Chart Libraries: Chart.js, ECharts, D3, Recharts",
        "url": "https://ihatereading.in/chart-libraries"
      }
    ]
  },
  {
    "title": "Mobile development",
    "items": [
      {
        "title": "Mobile App Frameworks: React Native, Flutter, Expo",
        "url": "https://ihatereading.in/mobile-app-frameworks"
      },
      {
        "title": "React Native UI Libraries: NativeWind, Gluestack",
        "url": "https://ihatereading.in/react-native-ui-libraries"
      },
      {
        "title": "Mobile Icon Libraries: React Native and Flutter Icon Sets",
        "url": "https://ihatereading.in/mobile-icon-libraries"
      },
      {
        "title": "Top Mobile Apps | iHateReading",
        "url": "https://ihatereading.in/top-mobile-apps"
      },
      {
        "title": "Push Notification Services: Firebase, OneSignal, Expo",
        "url": "https://ihatereading.in/push-notification-services"
      },
      {
        "title": "App Store Optimization (ASO) Tools: AppTweak, Sensor Tower",
        "url": "https://ihatereading.in/aso-tools"
      }
    ]
  },
  {
    "title": "Data and backend",
    "items": [
      {
        "title": "Vector Databases: Pinecone, Qdrant, Weaviate",
        "url": "https://ihatereading.in/vector-databases"
      },
      {
        "title": "Auth, BaaS and Database Providers: Supabase, Clerk",
        "url": "https://ihatereading.in/auth-baas-database-providers"
      },
      {
        "title": "Backend Frameworks: Hono, Express, FastAPI, NestJS",
        "url": "https://ihatereading.in/backend-frameworks"
      },
      {
        "title": "ORMs and Query Builders: Prisma, Drizzle, SQLAlchemy",
        "url": "https://ihatereading.in/orms"
      },
      {
        "title": "Queues, Background Jobs and Cron: BullMQ, Inngest, Temporal",
        "url": "https://ihatereading.in/queues-and-cron-jobs"
      },
      {
        "title": "File Storage and Object Storage: S3, Cloudflare R2",
        "url": "https://ihatereading.in/file-storage-providers"
      }
    ]
  },
  {
    "title": "SEO and growth",
    "items": [
      {
        "title": "Keyword Finder Tools: Free and Paid Keyword Research Tools",
        "url": "https://ihatereading.in/keyword-finder-tools"
      },
      {
        "title": "SERP APIs and Rank Data APIs for SEO: DataForSEO, SerpApi",
        "url": "https://ihatereading.in/serp-apis"
      },
      {
        "title": "AI Search Visibility Tools (GEO and AEO): Trackers",
        "url": "https://ihatereading.in/ai-search-visibility-tools"
      },
      {
        "title": "Lead Generation Tools: B2B Databases",
        "url": "https://ihatereading.in/lead-generation-tools"
      },
      {
        "title": "SEO MCP Servers for Claude Code: Search Console, DataForSEO",
        "url": "https://ihatereading.in/seo-mcp-servers"
      },
      {
        "title": "Site Audit and SEO Crawler Tools: Screaming Frog, Sitebulb",
        "url": "https://ihatereading.in/site-audit-crawlers"
      },
      {
        "title": "Page SEO, GEO & Website Audit Tools: Test Any URL for SEO",
        "url": "https://ihatereading.in/page-seo-geo-website-audit-tools"
      },
      {
        "title": "Backlink Tools: Ahrefs, Semrush, Moz",
        "url": "https://ihatereading.in/backlink-tools"
      },
      {
        "title": "Cold Email Tools: Instantly, Smartlead, Lemlist",
        "url": "https://ihatereading.in/cold-email-tools"
      },
      {
        "title": "Newsletter Platforms: Substack, beehiiv, Ghost, Kit",
        "url": "https://ihatereading.in/newsletter-platforms"
      }
    ]
  },
  {
    "title": "Business software",
    "items": [
      {
        "title": "CRM software: 41 CRMs Compared | iHateReading",
        "url": "https://ihatereading.in/crm-software"
      },
      {
        "title": "Project management and issue tracking tools",
        "url": "https://ihatereading.in/project-management-tools"
      },
      {
        "title": "Workflow automation and no-code tools: 37 tools Compared",
        "url": "https://ihatereading.in/workflow-automation-tools"
      },
      {
        "title": "Customer support, live chat and AI support agents",
        "url": "https://ihatereading.in/customer-support-tools"
      },
      {
        "title": "AI image and video generation APIs: 44 APIs Compared",
        "url": "https://ihatereading.in/ai-image-video-apis"
      },
      {
        "title": "E-commerce platforms: 37 platforms Compared | iHateReading",
        "url": "https://ihatereading.in/ecommerce-platforms"
      },
      {
        "title": "Website and landing page builders: 49 builders Compared",
        "url": "https://ihatereading.in/website-builders"
      },
      {
        "title": "BI and dashboard tools: 37 tools Compared | iHateReading",
        "url": "https://ihatereading.in/bi-dashboard-tools"
      },
      {
        "title": "Docs, notes and knowledge base tools: 45 tools Compared",
        "url": "https://ihatereading.in/docs-notes-knowledge-base-tools"
      },
      {
        "title": "GPU clouds and model hosting: 42 providers Compared",
        "url": "https://ihatereading.in/gpu-clouds-model-hosting"
      },
      {
        "title": "API development and testing tools: 48 tools Compared",
        "url": "https://ihatereading.in/api-development-testing-tools"
      }
    ]
  },
  {
    "title": "Build and ship",
    "items": [
      {
        "title": "SaaS Starter Kits and Boilerplates",
        "url": "https://ihatereading.in/saas-starter-kits"
      },
      {
        "title": "Universo - Extensive and Unique collection",
        "url": "https://ihatereading.in/universo"
      },
      {
        "title": "GitHub Trending Repositories - iHateReading",
        "url": "https://ihatereading.in/github-trending"
      },
      {
        "title": "Open-Source Projects: AI Tools, CRM & Templates",
        "url": "https://ihatereading.in/open-source"
      },
      {
        "title": "80+ Hosting and Deployment Platforms with Pricing: Vercel",
        "url": "https://ihatereading.in/hosting-deployment-platforms"
      },
      {
        "title": "Analytics and Monitoring Tools: PostHog, Plausible",
        "url": "https://ihatereading.in/analytics-monitoring-tools"
      },
      {
        "title": "CI/CD Tools: GitHub Actions, GitLab CI, CircleCI, Buildkite",
        "url": "https://ihatereading.in/cicd-tools"
      },
      {
        "title": "Feature Flag Tools: LaunchDarkly, PostHog, Unleash",
        "url": "https://ihatereading.in/feature-flag-tools"
      }
    ]
  }
];
export function filterStudyGroups(query:string):StudyGroup[]{
  const term=query.trim().toLocaleLowerCase();
  return studyGroups.map(group=>({...group,items:group.items.filter(item=>!term||[group.title,item.title,item.url].some(v=>v.toLocaleLowerCase().includes(term)))})).filter(group=>group.items.length);
}
