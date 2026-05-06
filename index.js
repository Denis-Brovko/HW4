import "dotenv/config";
import { Bot, session, Keyboard } from "grammy";
import { conversations, createConversation } from "@grammyjs/conversations";
import { calculateBMR, calculateTDEE } from "./utils.js";
import { initDB, saveUser, getUser, addMeal, getTodayMeals } from "./database.js";

const token = process.env.BOT_TOKEN;
if (!token) throw new Error("BOT_TOKEN is not defined in .env file");

const bot = new Bot(token);

// Ініціалізація БД
initDB();

// Налаштування сесій та розмов
bot.use(session({ initial: () => ({}) }));
bot.use(conversations());

/**
 * Валідація числа в діапазоні
 */
function isValidNumber(value, min, max) {
    const num = Number(value);
    return !isNaN(num) && num >= min && num <= max;
}

/**
 * Конверсейшн для налаштування профілю
 */
async function setProfile(conversation, ctx) {
    // 1. Вік
    await ctx.reply("Введіть ваш вік (10-100):");
    let age;
    while (true) {
        const newCtx = await conversation.waitFor("message:text");
        if (isValidNumber(newCtx.message.text, 10, 100)) {
            age = Number(newCtx.message.text);
            break;
        }
        await ctx.reply("Будь ласка, введіть коректний вік (число від 10 до 100):");
    }

    // 2. Зріст
    await ctx.reply("Введіть ваш зріст у см (100-250):");
    let height;
    while (true) {
        const newCtx = await conversation.waitFor("message:text");
        if (isValidNumber(newCtx.message.text, 100, 250)) {
            height = Number(newCtx.message.text);
            break;
        }
        await ctx.reply("Будь ласка, введіть коректний зріст (число від 100 до 250):");
    }

    // 3. Вага
    await ctx.reply("Введіть вашу вагу у кг (30-300):");
    let weight;
    while (true) {
        const newCtx = await conversation.waitFor("message:text");
        if (isValidNumber(newCtx.message.text, 30, 300)) {
            weight = Number(newCtx.message.text);
            break;
        }
        await ctx.reply("Будь ласка, введіть коректну вагу (число від 30 до 300):");
    }

    // 4. Стать
    const sexKeyboard = new Keyboard().text("male").text("female").oneTime();
    await ctx.reply("Оберіть вашу стать:", { reply_markup: sexKeyboard });
    let sex;
    while (true) {
        const newCtx = await conversation.waitFor("message:text");
        if (newCtx.message.text === "male" || newCtx.message.text === "female") {
            sex = newCtx.message.text;
            break;
        }
        await ctx.reply("Будь ласка, оберіть варіант: male або female", { reply_markup: sexKeyboard });
    }

    // 5. Активність
    const activityKeyboard = new Keyboard()
        .text("low").text("light").row()
        .text("medium").text("high").oneTime();
    
    await ctx.reply("Оберіть рівень вашої активності:\nlow (1.2)\nlight (1.375)\nmedium (1.55)\nhigh (1.725)", { 
        reply_markup: activityKeyboard 
    });
    
    let activity;
    const activities = ["low", "light", "medium", "high"];
    while (true) {
        const newCtx = await conversation.waitFor("message:text");
        if (activities.includes(newCtx.message.text)) {
            activity = newCtx.message.text;
            break;
        }
        await ctx.reply("Будь ласка, оберіть один з варіантів: low, light, medium, high", { reply_markup: activityKeyboard });
    }

    const bmr = calculateBMR(weight, height, age, sex);
    const tdee = calculateTDEE(bmr, activity);

    const userProfile = { 
        telegram_id: ctx.from.id, 
        age, 
        height, 
        weight, 
        sex, 
        activity_level: activity, 
        bmr, 
        tdee 
    };

    // Зберігаємо в БД
    saveUser(userProfile);

    await ctx.reply(`Профіль збережено в БД! ✅\n\nТвій BMR: ${bmr.toFixed(2)} ккал\nТвій TDEE: ${tdee.toFixed(2)} ккал`, {
        reply_markup: { remove_keyboard: true }
    });
}

/**
 * Конверсейшн для додавання їжі
 */
async function addMealConversation(conversation, ctx) {
    const profile = getUser(ctx.from.id);
    if (!profile) {
        await ctx.reply("Спочатку налаштуйте свій профіль за допомогою /set_profile, щоб я міг зберігати вашу їжу.");
        return;
    }

    await ctx.reply("Що ви їли?");
    const newCtx = await conversation.waitFor("message:text");
    const mealText = newCtx.message.text;
    
    // Додаємо в БД (калорії поки 0 за умовою)
    addMeal(ctx.from.id, mealText, 0);
    
    await ctx.reply("Прийом їжі збережено ✅");
}

bot.use(createConversation(setProfile));
bot.use(createConversation(addMealConversation));

// Обробка помилок
bot.catch((err) => {
    const ctx = err.ctx;
    console.error(`Error while handling update ${ctx.update.update_id}:`);
    console.error(err.error);
});

// Команди
bot.command("start", (ctx) => {
    return ctx.reply(
        "Привіт! 👋 Я ваш персональний асистент для підрахунку калорій.\n\n" +
        "Використовуйте /set_profile, щоб налаштувати свій профіль.\n" +
        "Використовуйте /add_meal, щоб записати прийом їжі.\n" +
        "Використовуйте /today, щоб переглянути записи за сьогодні."
    );
});

bot.command("help", (ctx) => {
    return ctx.reply(
        "Доступні команди:\n" +
        "/start - Початок роботи\n" +
        "/set_profile - Налаштувати дані (вік, вага тощо)\n" +
        "/my_profile - Переглянути збережені дані\n" +
        "/add_meal - Додати прийом їжі\n" +
        "/today - Прийоми їжі за сьогодні\n" +
        "/help - Список команд"
    );
});

bot.command("set_profile", async (ctx) => {
    await ctx.conversation.enter("setProfile");
});

bot.command("add_meal", async (ctx) => {
    await ctx.conversation.enter("addMealConversation");
});

bot.command("my_profile", (ctx) => {
    const profile = getUser(ctx.from.id);
    if (!profile) {
        return ctx.reply("Ви ще не налаштували профіль. Використовуйте /set_profile.");
    }

    return ctx.reply(
        `Твій профіль 👤\n` +
        `Вік: ${profile.age}\n` +
        `Зріст: ${profile.height} см\n` +
        `Вага: ${profile.weight} кг\n` +
        `Стать: ${profile.sex}\n` +
        `Активність: ${profile.activity_level}\n\n` +
        `BMR: ${profile.bmr.toFixed(2)} ккал\n` +
        `TDEE: ${profile.tdee.toFixed(2)} ккал`
    );
});

bot.command("today", (ctx) => {
    const meals = getTodayMeals(ctx.from.id);
    
    if (meals.length === 0) {
        return ctx.reply("Сьогодні ще немає записаних прийомів їжі.");
    }

    let totalCalories = 0;
    let message = "Сьогодні ви зʼїли:\n\n";
    
    meals.forEach((meal, index) => {
        const time = new Date(meal.timestamp).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
        message += `${index + 1}. ${meal.raw_text} (${time})\n`;
        totalCalories += meal.calories_estimated;
    });

    message += `\nВсього: ${totalCalories} kcal`;
    
    return ctx.reply(message);
});

bot.on("message:text", (ctx) => {
    return ctx.reply("Я не зовсім зрозумів. Спробуй /help.");
});

console.log("Бот успішно запущений з SQLite...");
bot.start();
