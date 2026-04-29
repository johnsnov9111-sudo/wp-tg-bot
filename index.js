// index.js — WP Telegram Publisher Bot (Main File)
require('dotenv').config();

const { Telegraf, Markup, Scenes, session } = require('telegraf');
const db   = require('./db');
const wp   = require('./wordpress');

const bot = new Telegraf(process.env.BOT_TOKEN);

// ═══════════════════════════════════════════════════════
// SCENE: Post Banana (Step-by-Step Wizard)
// ═══════════════════════════════════════════════════════
const postScene = new Scenes.WizardScene(
  'POST_WIZARD',

  // ── STEP 1: Title puchho ──
  async (ctx) => {
    ctx.wizard.state.post = {};
    await ctx.reply(
      '📝 *Blog ka Title bhejo:*\n\n_(Cancel karne ke liye /cancel likhein)_',
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  // ── STEP 2: Content puchho ──
  async (ctx) => {
    if (!ctx.message?.text) return ctx.reply('❗ Text me title bhejein.');
    if (ctx.message.text === '/cancel') return cancelScene(ctx);

    ctx.wizard.state.post.title = ctx.message.text.trim();

    await ctx.reply(
      `✅ Title: *${ctx.wizard.state.post.title}*\n\n✍️ Ab *Blog Content* bhejo:\n_(Long content, paragraphs, sab theek hai)_`,
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  // ── STEP 3: Image puchho ──
  async (ctx) => {
    if (!ctx.message?.text) return ctx.reply('❗ Text me content bhejein.');
    if (ctx.message.text === '/cancel') return cancelScene(ctx);

    ctx.wizard.state.post.content = ctx.message.text.trim();

    await ctx.reply(
      '🖼️ *Feature Image bhejo* (Photo attach karein)\n\n_Agar image nahi chahiye to /skip likhein_',
      { parse_mode: 'Markdown' }
    );
    return ctx.wizard.next();
  },

  // ── STEP 4: Category chunein ──
  async (ctx) => {
    if (ctx.message?.text === '/cancel') return cancelScene(ctx);

    // Image handle karo
    if (ctx.message?.photo) {
      const photo = ctx.message.photo[ctx.message.photo.length - 1]; // best quality
      const fileLink = await ctx.telegram.getFileLink(photo.file_id);
      ctx.wizard.state.post.imageUrl = fileLink.href;
    } else {
      ctx.wizard.state.post.imageUrl = null; // skip
    }

    // Site se categories lo
    const chatId = ctx.chat.id;
    const site = db.getSite(chatId);
    if (!site) return ctx.reply('❌ Site connected nahi hai. /connect se connect karein.');

    await ctx.reply('⏳ Categories load ho rahi hain...');

    try {
      const cats = await wp.getCategories(site.siteUrl, site.apiKey);
      ctx.wizard.state.categories = cats;

      // Inline keyboard banao
      const buttons = cats.map(c => [Markup.button.callback(c.name, `cat_${c.id}`)]);
      buttons.push([Markup.button.callback('📁 Uncategorized', 'cat_1')]);

      await ctx.reply(
        '📂 *Category chunein:*',
        { parse_mode: 'Markdown', ...Markup.inlineKeyboard(buttons) }
      );
      return ctx.wizard.next();
    } catch (err) {
      await ctx.reply('❌ Categories fetch nahi ho saki. Check karein site connected hai ya nahi.');
      return ctx.scene.leave();
    }
  },

  // ── STEP 5: Confirm & Publish ──
  async (ctx) => {
    if (ctx.message?.text === '/cancel') return cancelScene(ctx);

    // Category button press handle karo
    if (ctx.callbackQuery) {
      const data = ctx.callbackQuery.data;
      if (data.startsWith('cat_')) {
        const catId = parseInt(data.replace('cat_', ''));
        const cats = ctx.wizard.state.categories || [];
        const catName = cats.find(c => c.id === catId)?.name || 'Uncategorized';

        ctx.wizard.state.post.categoryId = catId;
        ctx.wizard.state.post.categoryName = catName;

        await ctx.answerCbQuery();
        await ctx.editMessageText(`✅ Category: *${catName}*`, { parse_mode: 'Markdown' });

        const { title, content, imageUrl, categoryName: cn } = ctx.wizard.state.post;
        const preview = [
          `📋 *Post Preview:*`,
          ``,
          `📌 *Title:* ${title}`,
          `📂 *Category:* ${cn}`,
          `🖼️ *Image:* ${imageUrl ? '✅ Attached' : '❌ None'}`,
          `📝 *Content Preview:* ${content.substring(0, 100)}...`,
          ``,
          `Publish karein?`,
        ].join('\n');

        await ctx.reply(preview, {
          parse_mode: 'Markdown',
          ...Markup.inlineKeyboard([
            [
              Markup.button.callback('🚀 Publish Karein', 'do_publish'),
              Markup.button.callback('📅 Draft Save Karein', 'do_draft'),
            ],
            [Markup.button.callback('❌ Cancel', 'do_cancel')],
          ]),
        });
      }

      if (data === 'do_publish' || data === 'do_draft') {
        await ctx.answerCbQuery();
        const status = data === 'do_publish' ? 'publish' : 'draft';
        await publishPost(ctx, status);
      }

      if (data === 'do_cancel') {
        await ctx.answerCbQuery();
        await ctx.editMessageText('❌ Cancel ho gaya.');
        return ctx.scene.leave();
      }
    }
  }
);

// Cancel helper
async function cancelScene(ctx) {
  await ctx.reply('❌ Post banane ka process cancel ho gaya.');
  return ctx.scene.leave();
}

// Publish karo
async function publishPost(ctx, status) {
  const chatId = ctx.chat.id;
  const site   = db.getSite(chatId);
  const post   = ctx.wizard.state.post;

  await ctx.editMessageText(`⏳ Post ${status === 'publish' ? 'publish' : 'draft me save'} ho rahi hai...`);

  try {
    const result = await wp.createPost(site.siteUrl, site.apiKey, {
      title:      post.title,
      content:    post.content,
      categoryId: post.categoryId,
      imageUrl:   post.imageUrl,
      status,
    });

    const msg = status === 'publish'
      ? `✅ *Post Publish Ho Gayi!*\n\n🔗 [Post Dekhein](${result.post_url})`
      : `📝 *Draft Save Ho Gaya!*\n\nPost ID: ${result.post_id}`;

    await ctx.editMessageText(msg, { parse_mode: 'Markdown' });
  } catch (err) {
    await ctx.editMessageText(`❌ Error: ${err.response?.data?.error || err.message}`);
  }

  return ctx.scene.leave();
}

// Stage setup
const stage = new Scenes.Stage([postScene]);
bot.use(session());
bot.use(stage.middleware());

// ═══════════════════════════════════════════════════════
// COMMANDS
// ═══════════════════════════════════════════════════════

// /start — Welcome message
bot.start(async (ctx) => {
  const site = db.getSite(ctx.chat.id);
  if (site) {
    await ctx.reply(
      `👋 *WP Telegram Publisher*\n\n✅ Connected: *${site.siteName}*\n\n*Kya karna chahte ho?*`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('✍️ Naya Post Likhein', 'new_post')],
          [Markup.button.callback('🔌 Site Disconnect Karein', 'disconnect')],
        ]),
      }
    );
  } else {
    await ctx.reply(
      `👋 *WP Telegram Publisher Bot*\n\n📌 Apni WordPress site connect karein:\n\n\`/connect SITE_URL API_KEY\`\n\n_Yeh details WordPress dashboard > Settings > TG Publisher me milegi_`,
      { parse_mode: 'Markdown' }
    );
  }
});

// Inline button handlers
bot.action('new_post', (ctx) => {
  ctx.answerCbQuery();
  ctx.scene.enter('POST_WIZARD');
});

bot.action('disconnect', async (ctx) => {
  await ctx.answerCbQuery();
  db.removeSite(ctx.chat.id);
  await ctx.editMessageText('🔌 Site disconnect ho gayi. /connect se dobara connect karein.');
});

// /connect — Site ko bot se link karo
bot.command('connect', async (ctx) => {
  const parts = ctx.message.text.split(' ').slice(1);
  if (parts.length < 2) {
    return ctx.reply(
      '❌ *Format sahi nahi hai*\n\n`/connect https://yoursite.com YOUR_API_KEY`\n\n_API Key WP Dashboard > Settings > TG Publisher me milegi_',
      { parse_mode: 'Markdown' }
    );
  }

  const [siteUrl, apiKey] = parts;
  const cleanUrl = siteUrl.replace(/\/$/, ''); // trailing slash remove

  await ctx.reply('⏳ Site verify ho rahi hai...');

  try {
    const info = await wp.verifySite(cleanUrl, apiKey);
    db.saveSite(ctx.chat.id, cleanUrl, apiKey, info.site);

    await ctx.reply(
      `✅ *Site Connect Ho Gayi!*\n\n🌐 *Site:* ${info.site}\n🔗 *URL:* ${cleanUrl}\n\n_Ab /post command se ya group me # se post karein_`,
      { parse_mode: 'Markdown' }
    );
  } catch (err) {
    const msg = err.response?.status === 401
      ? '❌ API Key galat hai. WP Dashboard se sahi key copy karein.'
      : `❌ Site verify nahi ho saki.\nError: ${err.message}`;
    await ctx.reply(msg);
  }
});

// /post — Wizard start karo
bot.command('post', async (ctx) => {
  const site = db.getSite(ctx.chat.id);
  if (!site) {
    return ctx.reply('❌ Pehle site connect karein: `/connect URL API_KEY`', { parse_mode: 'Markdown' });
  }
  ctx.scene.enter('POST_WIZARD');
});

// /cancel — Wizard se bahar
bot.command('cancel', (ctx) => ctx.scene.leave().then(() => ctx.reply('❌ Cancelled.')));

// /status — Connection check
bot.command('status', async (ctx) => {
  const site = db.getSite(ctx.chat.id);
  if (!site) return ctx.reply('❌ Koi site connected nahi hai.');

  try {
    const info = await wp.verifySite(site.siteUrl, site.apiKey);
    await ctx.reply(`✅ Connected: *${info.site}*\n🔗 ${site.siteUrl}`, { parse_mode: 'Markdown' });
  } catch {
    await ctx.reply('⚠️ Site se connect nahi ho pa raha. URL aur API key check karein.');
  }
});

// /help
bot.command('help', (ctx) =>
  ctx.reply(
    `📖 *WP Telegram Publisher — Help*\n\n` +
    `*Commands:*\n` +
    `/connect URL KEY — Site connect karein\n` +
    `/post — Naya blog post likhein\n` +
    `/status — Connection check karein\n` +
    `/cancel — Current action cancel karein\n\n` +
    `*Group me use:*\n` +
    `Group me \`#Title\` ke saath image bhejo — bot automatically post wizard shuru kar dega\n\n` +
    `*WordPress Plugin:*\n` +
    `Plugin WP Dashboard > Settings > TG Publisher me API Key milegi`,
    { parse_mode: 'Markdown' }
  )
);

// ═══════════════════════════════════════════════════════
// GROUP FEATURE: # se post trigger
// ═══════════════════════════════════════════════════════
bot.on('message', async (ctx) => {
  const text    = ctx.message?.text || ctx.message?.caption || '';
  const chatId  = ctx.chat.id;
  const userId  = ctx.from.id;

  // Sirf # wali messages handle karo
  if (!text.startsWith('#')) return;

  // Site connected hai?
  const site = db.getSite(chatId);
  if (!site) {
    return ctx.reply('❌ Pehle `/connect` se site connect karein.', { parse_mode: 'Markdown' });
  }

  // # ke baad title nikalo
  const firstLine = text.split('\n')[0];
  const title = firstLine.replace(/^#+\s*/, '').trim();
  const content = text.split('\n').slice(1).join('\n').trim();

  // Image attached hai?
  let imageUrl = null;
  if (ctx.message?.photo) {
    const photo = ctx.message.photo[ctx.message.photo.length - 1];
    const fileLink = await ctx.telegram.getFileLink(photo.file_id);
    imageUrl = fileLink.href;
  }

  // Session save karo
  db.saveSession(userId, { title, content, imageUrl, chatId, step: 'category' });

  // Categories fetch karo
  try {
    const cats = await wp.getCategories(site.siteUrl, site.apiKey);
    const buttons = cats.map(c => [Markup.button.callback(c.name, `gcat_${userId}_${c.id}`)]);

    await ctx.reply(
      `📌 *Title:* ${title}\n\n📂 *Category chunein:*`,
      {
        parse_mode: 'Markdown',
        ...Markup.inlineKeyboard(buttons),
      }
    );
  } catch (err) {
    await ctx.reply('❌ Categories load nahi ho saki: ' + err.message);
  }
});

// Group # category selection
bot.action(/^gcat_(\d+)_(\d+)$/, async (ctx) => {
  const userId = parseInt(ctx.match[1]);
  const catId  = parseInt(ctx.match[2]);

  const session = db.getSession(userId);
  if (!session) return ctx.answerCbQuery('❌ Session expire ho gaya. Dobara bhejein.');

  await ctx.answerCbQuery();

  const site = db.getSite(session.chatId);
  const cats = await wp.getCategories(site.siteUrl, site.apiKey).catch(() => []);
  const catName = cats.find(c => c.id === catId)?.name || 'Unknown';

  await ctx.editMessageText(
    `📌 *${session.title}*\n📂 Category: *${catName}*\n\nPublish karein?`,
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('🚀 Publish', `gpub_${userId}_${catId}_publish`),
          Markup.button.callback('📅 Draft', `gpub_${userId}_${catId}_draft`),
        ],
        [Markup.button.callback('❌ Cancel', `gcancel_${userId}`)],
      ]),
    }
  );
});

// Group publish action
bot.action(/^gpub_(\d+)_(\d+)_(publish|draft)$/, async (ctx) => {
  const userId = parseInt(ctx.match[1]);
  const catId  = parseInt(ctx.match[2]);
  const status = ctx.match[3];

  const session = db.getSession(userId);
  if (!session) return ctx.answerCbQuery('❌ Session expire ho gaya.');

  await ctx.answerCbQuery();
  await ctx.editMessageText('⏳ Post ho rahi hai...');

  const site = db.getSite(session.chatId);

  try {
    const result = await wp.createPost(site.siteUrl, site.apiKey, {
      title:      session.title,
      content:    session.content,
      categoryId: catId,
      imageUrl:   session.imageUrl,
      status,
    });

    db.clearSession(userId);

    const msg = status === 'publish'
      ? `✅ *Post Publish!*\n🔗 [Dekhein](${result.post_url})`
      : `📝 *Draft Saved!*`;

    await ctx.editMessageText(msg, { parse_mode: 'Markdown' });
  } catch (err) {
    await ctx.editMessageText('❌ Error: ' + (err.response?.data?.error || err.message));
  }
});

// Group cancel
bot.action(/^gcancel_(\d+)$/, async (ctx) => {
  const userId = parseInt(ctx.match[1]);
  db.clearSession(userId);
  await ctx.answerCbQuery();
  await ctx.editMessageText('❌ Cancel ho gaya.');
});

// ═══════════════════════════════════════════════════════
// BOT START — RENDER WEBHOOK MODE
// ═══════════════════════════════════════════════════════
const express = require('express');
const app = express();

const PORT        = process.env.PORT || 3000;
const WEBHOOK_URL = process.env.WEBHOOK_URL; // Render URL, e.g. https://app-name.onrender.com

if (WEBHOOK_URL) {
  // ── Webhook Mode (Render / Production) ──
  app.use(express.json());
  app.use(bot.webhookCallback('/webhook'));

  bot.telegram.setWebhook(`${WEBHOOK_URL}/webhook`)
    .then(() => console.log(`✅ Webhook set: ${WEBHOOK_URL}/webhook`));

  // Health check — Render ko pata chale server alive hai
  app.get('/', (req, res) => res.send('✅ WP Telegram Publisher Bot is running!'));

  app.listen(PORT, () => console.log(`✅ Server port ${PORT} pe chal raha hai`));

} else {
  // ── Polling Mode (Local Testing) ──
  bot.launch()
    .then(() => console.log('✅ Bot polling mode me chal raha hai (local)'))
    .catch(err => console.error('❌ Bot error:', err));
}

// Graceful stop
process.once('SIGINT',  () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
