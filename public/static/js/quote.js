/* 今日一句：内置英文名句按日期轮换，浏览器语音合成朗读 */
(function () {
  "use strict";

  const QUOTES = [
    { en: "The only way to do great work is to love what you do.", cn: "做出伟大工作的唯一方法，就是热爱你所做的事。", author: "Steve Jobs" },
    { en: "Life is what happens when you are busy making other plans.", cn: "生活就是你忙于制定其他计划时发生的事。", author: "John Lennon" },
    { en: "In the middle of difficulty lies opportunity.", cn: "困难之中，藏着机会。", author: "Albert Einstein" },
    { en: "It always seems impossible until it is done.", cn: "事情在完成之前，总显得不可能。", author: "Nelson Mandela" },
    { en: "The journey of a thousand miles begins with a single step.", cn: "千里之行，始于足下。", author: "Lao Tzu" },
    { en: "Success is not final, failure is not fatal: it is the courage to continue that counts.", cn: "成功不是终点，失败也非末日，重要的是继续前行的勇气。", author: "Winston Churchill" },
    { en: "Believe you can and you are halfway there.", cn: "相信自己能做到，你就已经成功了一半。", author: "Theodore Roosevelt" },
    { en: "What we think, we become.", cn: "心之所想，即人之所成。", author: "Buddha" },
    { en: "The future belongs to those who believe in the beauty of their dreams.", cn: "未来属于那些相信梦想之美的人。", author: "Eleanor Roosevelt" },
    { en: "You miss one hundred percent of the shots you do not take.", cn: "你没有投出的球，百分之百不会进。", author: "Wayne Gretzky" },
    { en: "Happiness is not something ready made. It comes from your own actions.", cn: "幸福不是现成之物，它来自你自己的行动。", author: "Dalai Lama" },
    { en: "The best way to predict the future is to invent it.", cn: "预测未来的最好方式，就是创造未来。", author: "Alan Kay" },
    { en: "Not all those who wander are lost.", cn: "并非所有徘徊的人都迷失了方向。", author: "J. R. R. Tolkien" },
    { en: "Do what you can, with what you have, where you are.", cn: "在你所在之处，用你所有的，做你能做的。", author: "Theodore Roosevelt" },
    { en: "Genius is one percent inspiration and ninety-nine percent perspiration.", cn: "天才是百分之一的灵感加上百分之九十九的汗水。", author: "Thomas Edison" },
    { en: "If you want to go fast, go alone. If you want to go far, go together.", cn: "想走得快，就独自前行；想走得远，就结伴同行。", author: "African Proverb" },
    { en: "The only thing we have to fear is fear itself.", cn: "我们唯一需要恐惧的，就是恐惧本身。", author: "Franklin D. Roosevelt" },
    { en: "I have not failed. I have just found ten thousand ways that will not work.", cn: "我没有失败，我只是找到了一万种行不通的方法。", author: "Thomas Edison" },
    { en: "Whether you think you can or you think you cannot, you are right.", cn: "无论你认为自己能还是不能，你都是对的。", author: "Henry Ford" },
    { en: "Stay hungry, stay foolish.", cn: "求知若饥，虚心若愚。", author: "Steve Jobs" },
    { en: "The unexamined life is not worth living.", cn: "未经审视的人生不值得度过。", author: "Socrates" },
    { en: "To be yourself in a world that is constantly trying to make you something else is the greatest accomplishment.", cn: "在一个不断想改变你的世界里做你自己，就是最了不起的成就。", author: "Ralph Waldo Emerson" },
    { en: "A room without books is like a body without a soul.", cn: "没有书的房间，就像没有灵魂的躯体。", author: "Cicero" },
    { en: "It is never too late to be what you might have been.", cn: "成为你本可以成为的人，永远都不算晚。", author: "George Eliot" },
    { en: "An investment in knowledge pays the best interest.", cn: "对知识的投资，收益最佳。", author: "Benjamin Franklin" },
    { en: "Courage is the first of human qualities because it is the quality which guarantees the others.", cn: "勇气是人类品质中的第一位，因为它保证了其他品质。", author: "Aristotle" },
    { en: "We are what we repeatedly do. Excellence, then, is not an act, but a habit.", cn: "我们重复做的事造就了我们，因此卓越不是行为，而是习惯。", author: "Aristotle" },
    { en: "The only limit to our realization of tomorrow is our doubts of today.", cn: "实现明天唯一的限制，是我们今天的疑虑。", author: "Franklin D. Roosevelt" },
    { en: "Never let the fear of striking out keep you from playing the game.", cn: "别让害怕出局的恐惧，阻止你上场。", author: "Babe Ruth" },
    { en: "Reading is to the mind what exercise is to the body.", cn: "阅读之于心灵，正如运动之于身体。", author: "Joseph Addison" },
    { en: "A smooth sea never made a skilled sailor.", cn: "平静的大海造就不了熟练的水手。", author: "English Proverb" },
    { en: "Little by little, one travels far.", cn: "一步一步，终能行远。", author: "J. R. R. Tolkien" },
    { en: "The secret of getting ahead is getting started.", cn: "领先的秘诀，就是开始行动。", author: "Mark Twain" },
    { en: "Do not watch the clock; do what it does. Keep going.", cn: "别盯着时钟，像它一样不停向前。", author: "Sam Levenson" }
  ];

  /* 以本地日历日期为准，每天前进一句；UTC 天数取整可避免夏令时造成跳句 */
  function todayIndex(total) {
    const now = new Date();
    const days = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
    return ((days % total) + total) % total;
  }

  function todayText() {
    const now = new Date();
    const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][now.getDay()];
    return (now.getMonth() + 1) + " 月 " + now.getDate() + " 日 · " + week;
  }

  function init() {
    const card = document.getElementById("dailyQuote");
    if (!card) return;
    const quote = QUOTES[todayIndex(QUOTES.length)];
    const enEl = document.getElementById("dailyQuoteEn");
    const cnEl = document.getElementById("dailyQuoteCn");
    const authorEl = document.getElementById("dailyQuoteAuthor");
    const dateEl = document.getElementById("dailyQuoteDate");
    if (!quote || !enEl || !cnEl) return;

    enEl.textContent = quote.en;
    cnEl.textContent = quote.cn;
    if (authorEl) authorEl.textContent = "— " + quote.author;
    if (dateEl) dateEl.textContent = todayText();
    card.hidden = false;

    const btn = document.getElementById("dailyQuoteSpeak");
    if (!btn) return;
    if (!("speechSynthesis" in window)) {
      btn.disabled = true;
      btn.title = "当前浏览器不支持语音播放";
      return;
    }
    btn.addEventListener("click", function () {
      if (window.ELS && window.ELS.speak) window.ELS.speak(quote.en);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
