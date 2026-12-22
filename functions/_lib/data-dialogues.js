// Generated from ~/workspace/english-studio/data/dialogues.json (dialogues array).
// Do not edit by hand; regenerate from the source JSON.
export default [
  {
    "id": "greeting",
    "title": "初次见面",
    "level": "小学",
    "icon": "ai",
    "desc": "和新同学打招呼，介绍自己的名字、家乡和喜欢的科目。",
    "turns": [
      {
        "npc": "Hi! I'm Lily. What's your name?",
        "cn": "你好！我是莉莉。你叫什么名字？",
        "options": [
          {
            "text": "My name is Tom.",
            "cn": "我叫汤姆。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm fine, thank you.",
            "cn": "我很好，谢谢。",
            "ok": false,
            "why": "对方在问名字，不是问你好不好，应回答 My name is ... / I'm ...。"
          },
          {
            "text": "Yes, I am.",
            "cn": "是的，我是。",
            "ok": false,
            "why": "What's your name? 不能用 Yes / No 回答，要说出名字。"
          }
        ]
      },
      {
        "npc": "Nice to meet you, Tom. Where are you from?",
        "cn": "很高兴认识你，汤姆。你来自哪里？",
        "options": [
          {
            "text": "I'm from Beijing.",
            "cn": "我来自北京。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm ten years old.",
            "cn": "我十岁。",
            "ok": false,
            "why": "Where are you from? 问的是地点，不是年龄。"
          },
          {
            "text": "It's Monday.",
            "cn": "今天是星期一。",
            "ok": false,
            "why": "对方问的是来自哪里，回答星期答非所问。"
          }
        ]
      },
      {
        "npc": "I'm from Shanghai. Do you like English?",
        "cn": "我来自上海。你喜欢英语吗？",
        "options": [
          {
            "text": "Yes, I do. It's fun.",
            "cn": "是的，我喜欢。它很有趣。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, I like.",
            "cn": "是的，我喜欢。",
            "ok": false,
            "why": "like 是及物动词，后面要有对象，可说 Yes, I do. 或 Yes, I like it."
          },
          {
            "text": "No, I am.",
            "cn": "不，我是。",
            "ok": false,
            "why": "Do 引导的疑问句要用 do / don't 回答，不能用 am。"
          }
        ]
      },
      {
        "npc": "Great! What's your favourite subject?",
        "cn": "太好了！你最喜欢的科目是什么？",
        "options": [
          {
            "text": "My favourite subject is English.",
            "cn": "我最喜欢的科目是英语。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I favourite English.",
            "cn": "我喜欢英语。",
            "ok": false,
            "why": "favourite 是形容词，句子里缺少 be 动词：My favourite subject is English."
          },
          {
            "text": "I have four classes.",
            "cn": "我有四节课。",
            "ok": false,
            "why": "对方问最喜欢的科目，不是问有几节课。"
          }
        ]
      },
      {
        "npc": "We have an English class today. Are you ready?",
        "cn": "今天我们有英语课。你准备好了吗？",
        "options": [
          {
            "text": "Yes, I'm ready.",
            "cn": "是的，我准备好了。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, I ready.",
            "cn": "是的，我准备好了。",
            "ok": false,
            "why": "ready 是形容词，前面要有 be 动词：I am ready."
          },
          {
            "text": "No, I'm ready.",
            "cn": "不，我准备好了。",
            "ok": false,
            "why": "No 和后面的意思矛盾，回答要保持前后一致。"
          }
        ]
      },
      {
        "npc": "Let's go to the classroom together!",
        "cn": "我们一起去教室吧！",
        "options": [
          {
            "text": "OK, let's go!",
            "cn": "好的，走吧！",
            "ok": true,
            "why": ""
          },
          {
            "text": "You're welcome.",
            "cn": "不客气。",
            "ok": false,
            "why": "You're welcome 用于回应感谢，这里应该表示同意邀请。"
          },
          {
            "text": "I'm sorry to hear that.",
            "cn": "听到这个我很难过。",
            "ok": false,
            "why": "这是安慰别人时说的话，不适合回应一起走的邀请。"
          }
        ]
      }
    ]
  },
  {
    "id": "shopping",
    "title": "在文具店",
    "level": "小学",
    "icon": "star",
    "desc": "买笔记本、问价格、付钱找零，练习购物常用表达。",
    "turns": [
      {
        "npc": "Good morning! Can I help you?",
        "cn": "早上好！需要帮忙吗？",
        "options": [
          {
            "text": "Yes, I'd like a notebook, please.",
            "cn": "是的，我想要一个笔记本。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm fine, thanks.",
            "cn": "我很好，谢谢。",
            "ok": false,
            "why": "店员是在问你要买什么，不是问你好不好。"
          },
          {
            "text": "Goodbye.",
            "cn": "再见。",
            "ok": false,
            "why": "刚进店就说再见，对话无法继续。"
          }
        ]
      },
      {
        "npc": "Sure. What colour do you want?",
        "cn": "好的。你想要什么颜色？",
        "options": [
          {
            "text": "Blue, please.",
            "cn": "请给我蓝色的。",
            "ok": true,
            "why": ""
          },
          {
            "text": "It's two yuan.",
            "cn": "它两元。",
            "ok": false,
            "why": "对方问颜色，不是问价格。"
          },
          {
            "text": "I'm twelve.",
            "cn": "我十二岁。",
            "ok": false,
            "why": "回答年龄答非所问。"
          }
        ]
      },
      {
        "npc": "Here you are. Anything else?",
        "cn": "给你。还要别的吗？",
        "options": [
          {
            "text": "No, thanks. How much is it?",
            "cn": "不用了，谢谢。多少钱？",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, please. Here you are.",
            "cn": "好的，给你。",
            "ok": false,
            "why": "Here you are 是递给别人东西时说的，顾客不需要说。"
          },
          {
            "text": "You're welcome.",
            "cn": "不客气。",
            "ok": false,
            "why": "这里没有人向你道谢，用不上 You're welcome。"
          }
        ]
      },
      {
        "npc": "It's six yuan.",
        "cn": "六元。",
        "options": [
          {
            "text": "Here's the money.",
            "cn": "钱给你。",
            "ok": true,
            "why": ""
          },
          {
            "text": "It's six yuan, too.",
            "cn": "它也六元。",
            "ok": false,
            "why": "重复对方的话没有意义，应该付钱或回应价格。"
          },
          {
            "text": "I don't like it.",
            "cn": "我不喜欢它。",
            "ok": false,
            "why": "不想买应该提前说，价格已经报出时应明确表示买或不买。"
          }
        ]
      },
      {
        "npc": "Thank you. Here's your change.",
        "cn": "谢谢。这是找你的零钱。",
        "options": [
          {
            "text": "Thank you very much.",
            "cn": "非常感谢。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Give me the change.",
            "cn": "把零钱给我。",
            "ok": false,
            "why": "祈使句语气生硬，购物时用 Thank you 更礼貌。"
          },
          {
            "text": "No change.",
            "cn": "不用找零。",
            "ok": false,
            "why": "对方已经把零钱递给你了，这样回答前后矛盾。"
          }
        ]
      },
      {
        "npc": "Have a nice day!",
        "cn": "祝你今天愉快！",
        "options": [
          {
            "text": "You too. Goodbye!",
            "cn": "你也是，再见！",
            "ok": true,
            "why": ""
          },
          {
            "text": "Nice to meet you.",
            "cn": "很高兴认识你。",
            "ok": false,
            "why": "已经聊完了，用 Nice to meet you 收尾不合适。"
          },
          {
            "text": "I'm sorry.",
            "cn": "对不起。",
            "ok": false,
            "why": "没有发生需要道歉的事情。"
          }
        ]
      }
    ]
  },
  {
    "id": "restaurant",
    "title": "在餐厅点餐",
    "level": "小学",
    "icon": "fire",
    "desc": "点餐、点饮料、评价食物，练习 would like 句型。",
    "turns": [
      {
        "npc": "Good evening! A table for two?",
        "cn": "晚上好！两位吗？",
        "options": [
          {
            "text": "Yes, please.",
            "cn": "是的，麻烦了。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Two tables, please.",
            "cn": "请给我两张桌子。",
            "ok": false,
            "why": "A table for two 是「一张两人桌」，回答 Yes, please 即可。"
          },
          {
            "text": "I'm two.",
            "cn": "我是两个。",
            "ok": false,
            "why": "说人数要用 There are two of us. / A table for two, please."
          }
        ]
      },
      {
        "npc": "Here's the menu. What would you like?",
        "cn": "这是菜单。您想要点什么？",
        "options": [
          {
            "text": "I'd like some noodles.",
            "cn": "我想要一些面条。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I like noodles yesterday.",
            "cn": "我昨天喜欢面条。",
            "ok": false,
            "why": "yesterday 是过去时间，like 表示状态一般不用过去式；点餐应用 I'd like ..."
          },
          {
            "text": "Yes, I would.",
            "cn": "是的，我想要。",
            "ok": false,
            "why": "What would you like? 要说出具体食物，不能只回答 Yes。"
          }
        ]
      },
      {
        "npc": "Would you like something to drink?",
        "cn": "您想喝点什么吗？",
        "options": [
          {
            "text": "A glass of water, please.",
            "cn": "请给我一杯水。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'd like a water glass.",
            "cn": "我想要一个水杯。",
            "ok": false,
            "why": "a glass of water 是「一杯水」，a water glass 指「装水的杯子」。"
          },
          {
            "text": "No, I'm hungry.",
            "cn": "不，我饿了。",
            "ok": false,
            "why": "对方问喝什么，回答饿不饿答非所问；可以说不喝，再补充想吃的。"
          }
        ]
      },
      {
        "npc": "Anything else?",
        "cn": "还要别的吗？",
        "options": [
          {
            "text": "That's all, thank you.",
            "cn": "就这些，谢谢。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, I'm full.",
            "cn": "是的，我饱了。",
            "ok": false,
            "why": "还没上菜就说饱了，逻辑矛盾；不想再点可说 That's all."
          },
          {
            "text": "No, thank you, yes.",
            "cn": "不，谢谢，是的。",
            "ok": false,
            "why": "No 和 yes 连用，意思自相矛盾。"
          }
        ]
      },
      {
        "npc": "Your food will come soon.",
        "cn": "您的食物很快就来。",
        "options": [
          {
            "text": "Thank you. I'm hungry.",
            "cn": "谢谢，我饿了。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Where is my food now?",
            "cn": "我的食物现在在哪？",
            "ok": false,
            "why": "语法没错，但语气像催促，服务员已经说明很快送到。"
          },
          {
            "text": "The food is a soon.",
            "cn": "食物是一个很快。",
            "ok": false,
            "why": "soon 是副词，不能加 a，也不能这样造句。"
          }
        ]
      },
      {
        "npc": "How is the food?",
        "cn": "食物怎么样？",
        "options": [
          {
            "text": "It's delicious!",
            "cn": "很好吃！",
            "ok": true,
            "why": ""
          },
          {
            "text": "It's very delicious!",
            "cn": "非常非常好吃！",
            "ok": false,
            "why": "delicious 本身表示「非常好吃」，一般不再用 very 修饰。"
          },
          {
            "text": "It is foods.",
            "cn": "它是食物们。",
            "ok": false,
            "why": "food 在此是不可数名词，且这样回答没有评价味道。"
          }
        ]
      }
    ]
  },
  {
    "id": "directions",
    "title": "问路",
    "level": "初中",
    "icon": "target",
    "desc": "询问图书馆怎么走，练习 turn left / next to / take a bus 等表达。",
    "turns": [
      {
        "npc": "Excuse me, where is the library?",
        "cn": "打扰一下，图书馆在哪里？",
        "options": [
          {
            "text": "Go along this street and turn left.",
            "cn": "沿着这条街走，然后左转。",
            "ok": true,
            "why": ""
          },
          {
            "text": "The library is a book.",
            "cn": "图书馆是一本书。",
            "ok": false,
            "why": "图书馆不是书，回答没有给出位置。"
          },
          {
            "text": "I am the library.",
            "cn": "我是图书馆。",
            "ok": false,
            "why": "这样回答无法帮助对方找到路。"
          }
        ]
      },
      {
        "npc": "Is it far from here?",
        "cn": "离这里远吗？",
        "options": [
          {
            "text": "No, it's about five minutes' walk.",
            "cn": "不远，大约走五分钟。",
            "ok": true,
            "why": ""
          },
          {
            "text": "No, it's five minutes by walk.",
            "cn": "不，走路五分钟。",
            "ok": false,
            "why": "步行固定说 on foot 或 five minutes' walk，不用 by walk。"
          },
          {
            "text": "Yes, it's near.",
            "cn": "是的，它很近。",
            "ok": false,
            "why": "Yes 和 near 意思矛盾，far 的反义是 near。"
          }
        ]
      },
      {
        "npc": "Can I take a bus?",
        "cn": "我可以坐公交车吗？",
        "options": [
          {
            "text": "Yes, you can take the No. 3 bus.",
            "cn": "可以，你可以坐 3 路公交。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, you can by bus.",
            "cn": "可以，你坐公交。",
            "ok": false,
            "why": "can 后面要接动词原形，应说 you can go by bus。"
          },
          {
            "text": "No, the bus is big.",
            "cn": "不，公交车很大。",
            "ok": false,
            "why": "车大不大和能不能坐没有关系。"
          }
        ]
      },
      {
        "npc": "Where is the bus stop?",
        "cn": "公交车站在哪里？",
        "options": [
          {
            "text": "It's on your right, next to the bank.",
            "cn": "在你右边，银行旁边。",
            "ok": true,
            "why": ""
          },
          {
            "text": "It's in the right.",
            "cn": "它在右里面。",
            "ok": false,
            "why": "表示方位用 on your right，不用 in the right。"
          },
          {
            "text": "It's very nice.",
            "cn": "它很好看。",
            "ok": false,
            "why": "对方问位置，回答外观没有帮助。"
          }
        ]
      },
      {
        "npc": "Thank you so much.",
        "cn": "非常感谢你。",
        "options": [
          {
            "text": "You're welcome.",
            "cn": "不客气。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Thank you.",
            "cn": "谢谢你。",
            "ok": false,
            "why": "别人向你道谢时应回应 You're welcome / That's OK。"
          },
          {
            "text": "No, thanks.",
            "cn": "不用，谢谢。",
            "ok": false,
            "why": "No, thanks 用于拒绝别人提供的东西，不是回应感谢。"
          }
        ]
      },
      {
        "npc": "Have a good day!",
        "cn": "祝你今天愉快！",
        "options": [
          {
            "text": "You too. Bye!",
            "cn": "你也是，再见！",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm sorry.",
            "cn": "对不起。",
            "ok": false,
            "why": "没有需要道歉的事。"
          },
          {
            "text": "Yes, I have.",
            "cn": "是的，我有。",
            "ok": false,
            "why": "Have a good day 是祝福语，不表示「有没有」。"
          }
        ]
      }
    ]
  },
  {
    "id": "school",
    "title": "校园生活",
    "level": "初中",
    "icon": "book",
    "desc": "聊课表、体育课和课后活动，练习一般现在时与 can 句型。",
    "turns": [
      {
        "npc": "Hi, Tom. Why are you so happy?",
        "cn": "嗨，汤姆。你为什么这么开心？",
        "options": [
          {
            "text": "Because we have a PE class today.",
            "cn": "因为今天有体育课。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Because I'm happy.",
            "cn": "因为我开心。",
            "ok": false,
            "why": "用 happy 解释 happy，等于没有回答原因。"
          },
          {
            "text": "Yes, I am happy.",
            "cn": "是的，我很开心。",
            "ok": false,
            "why": "Why 提问要用 Because ... 说明原因。"
          }
        ]
      },
      {
        "npc": "What's your favourite class?",
        "cn": "你最喜欢什么课？",
        "options": [
          {
            "text": "I like PE best.",
            "cn": "我最喜欢体育课。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I favourite is PE.",
            "cn": "我最喜欢的是体育。",
            "ok": false,
            "why": "缺少主语和 be 动词，应说 My favourite class is PE."
          },
          {
            "text": "PE is a class.",
            "cn": "体育是一门课。",
            "ok": false,
            "why": "这句话是废话，没有回答「最喜欢」。"
          }
        ]
      },
      {
        "npc": "Can you play basketball?",
        "cn": "你会打篮球吗？",
        "options": [
          {
            "text": "Yes, I can play it well.",
            "cn": "会，我打得不错。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Yes, I can playing.",
            "cn": "是的，我会打。",
            "ok": false,
            "why": "can 后面接动词原形，不能接 playing。"
          },
          {
            "text": "Yes, I am.",
            "cn": "是的，我是。",
            "ok": false,
            "why": "Can 提问要用 can / can't 回答。"
          }
        ]
      },
      {
        "npc": "Let's play together after school.",
        "cn": "放学后我们一起打吧。",
        "options": [
          {
            "text": "Good idea!",
            "cn": "好主意！",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm sorry to hear that.",
            "cn": "听到这个我很难过。",
            "ok": false,
            "why": "这是安慰用语，不适合回应邀请。"
          },
          {
            "text": "After school is a time.",
            "cn": "放学是一个时间。",
            "ok": false,
            "why": "回答生硬且没有回应邀请。"
          }
        ]
      },
      {
        "npc": "What time does it start?",
        "cn": "几点开始？",
        "options": [
          {
            "text": "It starts at four o'clock.",
            "cn": "四点开始。",
            "ok": true,
            "why": ""
          },
          {
            "text": "It start at four o'clock.",
            "cn": "它四点开始。",
            "ok": false,
            "why": "主语 it 是第三人称单数，动词要加 s：starts。"
          },
          {
            "text": "It's four o'clock start.",
            "cn": "它是四点的开始。",
            "ok": false,
            "why": "语序和词性都不对，应说 It starts at four o'clock."
          }
        ]
      },
      {
        "npc": "See you at the playground.",
        "cn": "操场见。",
        "options": [
          {
            "text": "See you!",
            "cn": "再见！",
            "ok": true,
            "why": ""
          },
          {
            "text": "See you yesterday.",
            "cn": "昨天见。",
            "ok": false,
            "why": "约好的是以后见面，不能用 yesterday。"
          },
          {
            "text": "I see you are a playground.",
            "cn": "我看你是个操场。",
            "ok": false,
            "why": "把 see you 当成「看见你」，理解错了。"
          }
        ]
      }
    ]
  },
  {
    "id": "travel",
    "title": "旅行计划",
    "level": "初中",
    "icon": "clock",
    "desc": "讨论假期去哪、怎么去、待多久，练习一般将来时。",
    "turns": [
      {
        "npc": "Where are you going for the holiday?",
        "cn": "假期你打算去哪里？",
        "options": [
          {
            "text": "I'm going to Sanya with my family.",
            "cn": "我要和家人去三亚。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I go to Sanya yesterday.",
            "cn": "我昨天去三亚。",
            "ok": false,
            "why": "时间状语 yesterday 与问句的将来时间不一致。"
          },
          {
            "text": "I'm going by happy.",
            "cn": "我开心地去。",
            "ok": false,
            "why": "by 后面接交通方式，不能接形容词 happy。"
          }
        ]
      },
      {
        "npc": "How will you get there?",
        "cn": "你们怎么去那里？",
        "options": [
          {
            "text": "We'll go there by plane.",
            "cn": "我们坐飞机去。",
            "ok": true,
            "why": ""
          },
          {
            "text": "We'll go there by a plane.",
            "cn": "我们坐一架飞机去。",
            "ok": false,
            "why": "by plane 是固定搭配，中间不加冠词。"
          },
          {
            "text": "We'll go there on plane.",
            "cn": "我们在飞机上去。",
            "ok": false,
            "why": "交通工具用 by plane，不用 on plane。"
          }
        ]
      },
      {
        "npc": "How long will you stay?",
        "cn": "你们会待多久？",
        "options": [
          {
            "text": "For about a week.",
            "cn": "大约一周。",
            "ok": true,
            "why": ""
          },
          {
            "text": "In a week ago.",
            "cn": "在一周以前。",
            "ok": false,
            "why": "ago 表示过去，不能和将来时的问句搭配。"
          },
          {
            "text": "It's a week very long.",
            "cn": "这是一个很长的星期。",
            "ok": false,
            "why": "语序混乱，回答时长用 for a week 即可。"
          }
        ]
      },
      {
        "npc": "What will you do there?",
        "cn": "你们在那里会做什么？",
        "options": [
          {
            "text": "We'll swim in the sea and eat seafood.",
            "cn": "我们会在海里游泳、吃海鲜。",
            "ok": true,
            "why": ""
          },
          {
            "text": "We'll swimming in the sea.",
            "cn": "我们将在海里游泳。",
            "ok": false,
            "why": "will 后面接动词原形，应说 will swim。"
          },
          {
            "text": "We'll do swimming sea.",
            "cn": "我们将做游泳海。",
            "ok": false,
            "why": "动词搭配和介词都缺失，应说 swim in the sea。"
          }
        ]
      },
      {
        "npc": "Sounds great! Don't forget your sunglasses.",
        "cn": "听起来不错！别忘了带太阳镜。",
        "options": [
          {
            "text": "Thanks. I'll take them.",
            "cn": "谢谢，我会带上它们的。",
            "ok": true,
            "why": ""
          },
          {
            "text": "Thanks. I'll take it.",
            "cn": "谢谢，我会带上它的。",
            "ok": false,
            "why": "sunglasses 是复数，代词要用 them。"
          },
          {
            "text": "I don't forget.",
            "cn": "我不会忘记。",
            "ok": false,
            "why": "表达「不会忘记」用 I won't forget，用 don't 时态不对。"
          }
        ]
      },
      {
        "npc": "Have a wonderful trip!",
        "cn": "祝你旅途愉快！",
        "options": [
          {
            "text": "Thank you! I can't wait.",
            "cn": "谢谢！我都等不及了。",
            "ok": true,
            "why": ""
          },
          {
            "text": "I'm sorry to hear that.",
            "cn": "听到这个我很难过。",
            "ok": false,
            "why": "对方在祝福你，应表示感谢。"
          },
          {
            "text": "Yes, I have a trip.",
            "cn": "是的，我有一次旅行。",
            "ok": false,
            "why": "Have a wonderful trip 是祝福语，不需要回答 have。"
          }
        ]
      }
    ]
  }
];
