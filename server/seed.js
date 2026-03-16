const { run, get, all, initialize } = require('./db');
const { hashPassword } = require('./middleware/auth');

const CHANNELS = [
  { name: 'Product Ideas', slug: 'product-ideas', description: 'Share and discuss new product ideas and feature requests', icon: '\ud83d\udca1', sort_order: 1 },
  { name: 'AI Best Practices', slug: 'ai-best-practices', description: 'Best practices for AI implementation and usage', icon: '\ud83e\udd16', sort_order: 2 },
  { name: 'Internal Improvements', slug: 'internal-improvements', description: 'Suggestions for improving internal tools and processes', icon: '\ud83d\udd27', sort_order: 3 },
  { name: 'Customer Experience', slug: 'customer-experience', description: 'Ideas and feedback related to customer experience', icon: '\u2b50', sort_order: 4 },
  { name: 'Innovation Lab', slug: 'innovation-lab', description: 'Experimental ideas and cutting-edge technology discussions', icon: '\ud83d\ude80', sort_order: 5 },
  { name: 'Process Improvement', slug: 'process-improvement', description: 'Streamline workflows and improve team efficiency', icon: '\ud83d\udccb', sort_order: 6 },
  { name: 'AI Learning Hub', slug: 'ai-learning-hub', description: 'Resources and discussions for learning about AI', icon: '\ud83e\udde0', sort_order: 7 }
];

async function seed() {
  try {
    await initialize();
    console.log('Seeding database...');

    // Check if data already exists
    const existingUsers = await get('SELECT COUNT(*) AS count FROM users');
    if (existingUsers.count > 0) {
      console.log('Database already seeded. Skipping...');
      process.exit(0);
    }

    // Create channels
    for (const ch of CHANNELS) {
      await run(
        'INSERT INTO channels (name, slug, description, icon, sort_order) VALUES (?, ?, ?, ?, ?)',
        [ch.name, ch.slug, ch.description, ch.icon, ch.sort_order]
      );
    }
    console.log(`Created ${CHANNELS.length} channels`);

    // Create admin user
    const adminHash = await hashPassword('admin123');
    await run(
      `INSERT INTO users (email, username, display_name, password_hash, role, avatar_color)
       VALUES (?, ?, ?, ?, 'admin', ?)`,
      ['admin@agilysys.com', 'admin', 'Admin User', adminHash, '#4F46E5']
    );
    const admin = await get('SELECT id FROM users WHERE email = ?', ['admin@agilysys.com']);
    console.log('Created admin user (admin@agilysys.com / admin123)');

    // Create sample members
    const member1Hash = await hashPassword('member123');
    await run(
      `INSERT INTO users (email, username, display_name, password_hash, role, avatar_color)
       VALUES (?, ?, ?, ?, 'member', ?)`,
      ['sarah@agilysys.com', 'sarah', 'Sarah Johnson', member1Hash, '#7C3AED']
    );
    const member1 = await get('SELECT id FROM users WHERE email = ?', ['sarah@agilysys.com']);

    const member2Hash = await hashPassword('member123');
    await run(
      `INSERT INTO users (email, username, display_name, password_hash, role, avatar_color)
       VALUES (?, ?, ?, ?, 'member', ?)`,
      ['mike@agilysys.com', 'mike', 'Mike Chen', member2Hash, '#059669']
    );
    const member2 = await get('SELECT id FROM users WHERE email = ?', ['mike@agilysys.com']);
    console.log('Created 2 sample members');

    // Get channel IDs
    const channels = await all('SELECT id, slug FROM channels');
    const channelMap = {};
    channels.forEach(c => { channelMap[c.slug] = c.id; });

    // Create sample posts
    const posts = [
      {
        title: 'AI-Powered Customer Recommendations Engine',
        body: 'We should build a recommendation engine that uses machine learning to suggest relevant products to customers based on their browsing history and purchase patterns. This could significantly increase cross-sell opportunities and improve customer satisfaction.\n\nKey features:\n- Collaborative filtering based on similar customer profiles\n- Real-time recommendations during browsing sessions\n- A/B testing framework to measure conversion impact',
        author_id: member1.id,
        channel_id: channelMap['product-ideas'],
        is_anonymous: 0,
        category: 'feature'
      },
      {
        title: 'Prompt Engineering Guidelines for Our Team',
        body: 'I have compiled a set of prompt engineering best practices that we should adopt across the organization. These guidelines cover structured prompting, chain-of-thought reasoning, and few-shot learning techniques.\n\nTopics covered:\n1. System prompt design patterns\n2. Temperature and token management\n3. Output formatting strategies\n4. Error handling for AI responses',
        author_id: admin.id,
        channel_id: channelMap['ai-best-practices'],
        is_anonymous: 0,
        category: 'guide'
      },
      {
        title: 'Streamline Our CI/CD Pipeline',
        body: 'Our current deployment pipeline takes too long. I propose we move to a containerized approach with parallel testing stages. This could reduce our deployment time from 45 minutes to under 15 minutes.\n\nProposed changes:\n- Dockerize all microservices\n- Run unit and integration tests in parallel\n- Implement canary deployments for production',
        author_id: member2.id,
        channel_id: channelMap['internal-improvements'],
        is_anonymous: 0,
        category: 'improvement'
      },
      {
        title: 'Anonymous Feedback: Onboarding Experience Needs Work',
        body: 'The current onboarding flow for new customers is confusing and has too many steps. I have received multiple complaints about the verification process being unintuitive. We need to simplify this urgently.\n\nPain points:\n- Too many form fields on signup\n- Email verification takes too long\n- No progress indicator during setup',
        author_id: member1.id,
        channel_id: channelMap['customer-experience'],
        is_anonymous: 1,
        category: 'feedback'
      },
      {
        title: 'Exploring WebAssembly for Performance-Critical Modules',
        body: 'I have been experimenting with compiling our data processing modules to WebAssembly and the results are promising. We are seeing 3-5x performance improvements for computational tasks in the browser.\n\nBenchmark results and a proof of concept are available in the shared drive. Would love to discuss feasibility for production use.',
        author_id: member2.id,
        channel_id: channelMap['innovation-lab'],
        is_anonymous: 0,
        category: 'research'
      },
      {
        title: 'Weekly Stand-up Format Proposal',
        body: 'Our current stand-up meetings often run over time. I suggest we adopt an async-first approach where team members post updates in a dedicated channel, and we only meet synchronously for blockers.\n\nProposed format:\n- Daily async updates by 10 AM\n- 15-minute sync meeting only on Mondays\n- Blocker-focused discussions as needed',
        author_id: admin.id,
        channel_id: channelMap['process-improvement'],
        is_anonymous: 0,
        category: 'proposal'
      },
      {
        title: 'Getting Started with LangChain for Internal Tools',
        body: 'I put together a beginner-friendly guide for using LangChain to build AI-powered internal tools. This covers setting up chains, working with vector stores, and building conversational agents.\n\nThe tutorial includes code examples and a sample project that demonstrates how to build an internal knowledge base chatbot.',
        author_id: member1.id,
        channel_id: channelMap['ai-learning-hub'],
        is_anonymous: 0,
        category: 'tutorial'
      },
      {
        title: 'RAG Architecture Patterns for Enterprise Applications',
        body: 'Retrieval-Augmented Generation (RAG) is becoming essential for enterprise AI applications. Here is a breakdown of the key architectural patterns we should consider:\n\n1. Naive RAG - Simple retrieval and generation\n2. Advanced RAG - With query rewriting and re-ranking\n3. Modular RAG - Composable pipeline components\n\nEach pattern has trade-offs in terms of latency, accuracy, and cost.',
        author_id: member2.id,
        channel_id: channelMap['ai-learning-hub'],
        is_anonymous: 0,
        category: 'guide'
      }
    ];

    for (const post of posts) {
      await run(
        `INSERT INTO posts (title, body, author_id, channel_id, is_anonymous, category)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [post.title, post.body, post.author_id, post.channel_id, post.is_anonymous, post.category]
      );
    }
    console.log(`Created ${posts.length} sample posts`);

    // Get post IDs for comments and upvotes
    const allPosts = await all('SELECT id FROM posts ORDER BY id ASC');

    // Add comments
    const comments = [
      { body: 'This is a great idea! We should prioritize this for Q2.', author_id: admin.id, post_id: allPosts[0].id, parent_id: null, is_anonymous: 0 },
      { body: 'I agree, the ROI on this could be huge. Happy to help with the ML model selection.', author_id: member2.id, post_id: allPosts[0].id, parent_id: null, is_anonymous: 0 },
      { body: 'These guidelines are exactly what we needed. Can we schedule a workshop?', author_id: member1.id, post_id: allPosts[1].id, parent_id: null, is_anonymous: 0 },
      { body: 'Great point about the CI/CD pipeline. Docker would solve a lot of our issues.', author_id: admin.id, post_id: allPosts[2].id, parent_id: null, is_anonymous: 0 },
      { body: 'The LangChain guide is super helpful! Thanks for putting this together.', author_id: member2.id, post_id: allPosts[6].id, parent_id: null, is_anonymous: 0 },
      { body: 'Could you add a section on vector database selection?', author_id: admin.id, post_id: allPosts[7].id, parent_id: null, is_anonymous: 0 }
    ];

    for (const comment of comments) {
      const result = await run(
        'INSERT INTO comments (body, author_id, post_id, parent_id, is_anonymous) VALUES (?, ?, ?, ?, ?)',
        [comment.body, comment.author_id, comment.post_id, comment.parent_id, comment.is_anonymous]
      );

      // Add a reply to the first comment
      if (comment.post_id === allPosts[0].id && comment.author_id === admin.id) {
        await run(
          'INSERT INTO comments (body, author_id, post_id, parent_id, is_anonymous) VALUES (?, ?, ?, ?, ?)',
          ['Thanks! I will put together a detailed proposal with timeline estimates.', member1.id, allPosts[0].id, result.lastID, 0]
        );
        await run('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?', [allPosts[0].id]);
      }

      await run('UPDATE posts SET comment_count = comment_count + 1 WHERE id = ?', [comment.post_id]);
    }
    console.log('Created sample comments');

    // Add upvotes
    const upvotes = [
      { user_id: admin.id, post_id: allPosts[0].id },
      { user_id: member2.id, post_id: allPosts[0].id },
      { user_id: member1.id, post_id: allPosts[1].id },
      { user_id: member2.id, post_id: allPosts[1].id },
      { user_id: admin.id, post_id: allPosts[2].id },
      { user_id: member1.id, post_id: allPosts[2].id },
      { user_id: admin.id, post_id: allPosts[4].id },
      { user_id: member1.id, post_id: allPosts[4].id },
      { user_id: member2.id, post_id: allPosts[4].id },
      { user_id: admin.id, post_id: allPosts[6].id },
      { user_id: member2.id, post_id: allPosts[6].id },
      { user_id: member1.id, post_id: allPosts[7].id },
      { user_id: admin.id, post_id: allPosts[7].id },
      { user_id: member1.id, post_id: allPosts[5].id }
    ];

    for (const upvote of upvotes) {
      await run(
        'INSERT INTO upvotes (user_id, post_id) VALUES (?, ?)',
        [upvote.user_id, upvote.post_id]
      );
      await run(
        'UPDATE posts SET upvote_count = upvote_count + 1 WHERE id = ?',
        [upvote.post_id]
      );
    }
    console.log('Created sample upvotes');

    console.log('\nSeed completed successfully!');
    console.log('---');
    console.log('Admin login: admin@agilysys.com / admin123');
    console.log('Member login: sarah@agilysys.com / member123');
    console.log('Member login: mike@agilysys.com / member123');
    process.exit(0);
  } catch (err) {
    console.error('Seed error:', err);
    process.exit(1);
  }
}

seed();
