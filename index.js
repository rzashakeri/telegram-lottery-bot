const TelegramBot = require("node-telegram-bot-api");
const http = require("http");

// --- Health check server (required for Freebuff preview) ---
const PORT = process.env.PORT || 3000;
http
  .createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("Bot is running");
  })
  .listen(PORT, "0.0.0.0", () => {
    console.log(`🌐 Health check on port ${PORT}`);
  });

// --- Configuration ---
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) {
  console.error(
    "❌ TELEGRAM_BOT_TOKEN environment variable is not set.",
  );
  process.exit(1);
}

// --- Bot Instance ---
const bot = new TelegramBot(TOKEN, { polling: true });

// --- State (in-memory) ---
// Structure: Map<chatId, Set<userId>>
// Each chat (group) keeps its own participant list.
const participants = new Map();

function getParticipants(chatId) {
  if (!participants.has(chatId)) {
    participants.set(chatId, new Map());
  }
  return participants.get(chatId);
}

// --- Helper: extract display name ---
function displayName(user) {
  const parts = [user.first_name, user.last_name].filter(Boolean);
  return parts.join(" ") || user.username || String(user.id);
}

// --- Commands ---

// /start_lottery – send an inline button to join
bot.onText(/\/start_lottery/, async (msg) => {
  const chatId = msg.chat.id;

  // Only works in groups / supergroups
  if (msg.chat.type === "private") {
    return bot.sendMessage(
      chatId,
      "⚠️ این دستور فقط در گروه‌ها کار می‌کند.",
    );
  }

  // Clear previous participants for a fresh round
  participants.delete(chatId);

  await bot.sendMessage(
    chatId,
    "🎲قرعه‌کشی شروع شد!\n\nروی دکمه زیر کلیک کنید تا شرکت کنید.",
    {
      reply_markup: {
        inline_keyboard: [
          [{ text: "✅ شرکت می‌کنم", callback_data: "join_lottery" }],
        ],
      },
    },
  );
});

// /draw – pick random winner(s). Usage: /draw or /draw 5
bot.onText(/\/draw(?:\s+(\d+))?/, async (msg, match) => {
  const chatId = msg.chat.id;

  if (msg.chat.type === "private") {
    return bot.sendMessage(
      chatId,
      "⚠️ این دستور فقط در گروه‌ها کار می‌کند.",
    );
  }

  const list = getParticipants(chatId);

  if (list.size === 0) {
    return bot.sendMessage(
      chatId,
      "❌ هنوز کسی شرکت نکرده است.\nابتدا /start_lottery را ارسال کنید.",
    );
  }

  // Determine how many winners to pick (default: 1)
  const requested = match[1] ? parseInt(match[1], 10) : 1;
  const count = Math.min(requested, list.size);

  if (requested > list.size) {
    await bot.sendMessage(
      chatId,
      `⚠️ تعداد درخواستی (${requested}) بیشتر از شرکت‌کنندگان (${list.size}) است.\nهمه ${list.size} نفر انتخاب می‌شوند.`,
    );
  }

  // Shuffle and pick
  const entries = Array.from(list.values());
  const shuffled = entries.sort(() => Math.random() - 0.5);
  const winners = shuffled.slice(0, count);

  // Format winner list with clickable profile links
  let text = "🏆 تبریک!\n\n";
  if (count === 1) {
    text += `برنده قرعه‌کشی:\n👤 [${winners[0].name}](tg://user?id=${winners[0].id})`;
  } else {
    text += `${count} برنده قرعه‌کشی:\n`;
    winners.forEach((w, i) => {
      text += `${i + 1}. 👤 [${w.name}](tg://user?id=${w.id})\n`;
    });
  }
  text += "\n\n🎉🎉🎉";

  await bot.sendMessage(chatId, text);

  // Reset after draw
  participants.delete(chatId);
});

// /reset – clear participant list manually
bot.onText(/\/(?:reset|cancel)/, (msg) => {
  const chatId = msg.chat.id;

  if (msg.chat.type === "private") {
    return bot.sendMessage(
      chatId,
      "⚠️ این دستور فقط در گروه‌ها کار می‌کند.",
    );
  }

  participants.delete(chatId);
  bot.sendMessage(chatId, "🗑 لیست شرکت‌کنندگان پاک شد.");
});

// --- Callback query handler (inline button clicks) ---
bot.on("callback_query", async (query) => {
  const chatId = query.message.chat.id;
  const user = query.from;

  if (query.data !== "join_lottery") return;

  const list = getParticipants(chatId);

  if (list.has(user.id)) {
    return bot.answerCallbackQuery(query.id, {
      text: "شما قبلاً شرکت کرده‌اید!",
      show_alert: true,
    });
  }

  list.set(user.id, { id: user.id, name: displayName(user) });

  await bot.answerCallbackQuery(query.id, {
    text: `✅ ${displayName(user)} ثبت شد! (${list.size} نفر شرکت کردند)`,
    show_alert: false,
  });

  // Notify the group
  await bot.sendMessage(
    chatId,
    `✅ ${displayName(user)} به قرعه‌کشی پیوست! (${list.size} نفر شرکت کردند)`,
  );
});

// --- Startup ---
console.log("🤖 ربات قرعه‌کشی تلگرام فعال شد!");
console.log("   دستورات:");
console.log("   /start_lottery     - شروع قرعه‌کشی");
console.log("   /draw             - انتخاب ۱ برنده");
console.log("   /draw 5           - انتخاب ۵ برنده");
console.log("   /reset            - پاک کردن لیست");
