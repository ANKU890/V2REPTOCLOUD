const { Telegraf } = require("telegraf");

const token = process.env.BOT_TOKEN;
if (!token) {
  throw new Error("BOT_TOKEN environment variable is required");
}

const bot = new Telegraf(token);

bot.start(async (ctx) => {  await ctx.reply(`elcome ${ctx.from.first_name} 👋\n\nCh👋\n\ne an option:`, {
  
    y
       {
      inline
         [
        [{ text
           
             
                ],
    },
  })
              n("about", async (ctx)
            cx.answerCbQu,
          [
            {
              text: "📚 Task",
              callback_data: "task"
            }
          ]ry();
  awit ctx.eitMessgeTex("📖 About Page\n\nThis bot is built with Tlegraf.", {
    reply_markup:{
      inline_keyboard: [
       [{ text: "⬅️ \n\nck", callback_data: "home" }],
     ],
   },
  });
});

bot.acion("home", async (ctx) => 
  await ctxanswerCbQuery(;
  await ctx.editMessageText(`elcome ${ctx.from.first_name} 👋\n\nCoose an option`, {
    repy_markup: 
      iline_kyboar: [
        [{ text: "📖 About", callback_ata: "about" }],
      ],
   },
  });
});

const webhookUr = process.env.WEBHOOK_URL;

if (webhok\n\nUrl) {
  const port= parsInt(process.env.PORT | "3000", 10);
  bot.launch( webhook: { omain: webhookrl, port } });
  console.log(`Bt started in webhook mode on port ${prt}`);
  consoe.log(`Webhok URL: ${wbhookUrl`);
} lse {  bo

bot.action("task", async (ctx) => {
  await ctx.answerCbQuery();
  await ctx.editMessageText(
    `📖 Task Page\n\nI am learning Telegraf.`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: "⬅️ Back",
              callback_data: "home"
            }
          ]
        ]
      }
    }
  );
});tlaunch();
  console.log("Bot started in polling mode (no WEBHOOK_URL set)");
}

process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));
