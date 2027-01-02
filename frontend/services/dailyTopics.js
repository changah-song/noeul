// The daily article's topics. The reader picks a category and the day decides
// the topic, the same one for everybody: each category goes through its list a
// day at a time. Each name is a Wikipedia article in the language it is in
// (all checked 2027-01-03).

export const TOPIC_CATEGORIES = [
    { id: 'food', icon: 'coffee' },
    { id: 'history', icon: 'clock' },
    { id: 'places', icon: 'map-pin' },
    { id: 'nature', icon: 'feather' },
    { id: 'culture', icon: 'music' },
    { id: 'science', icon: 'compass' },
];

const TOPICS = {
    zh: {
        food: [
            '火锅', '茶', '饺子', '豆腐', '月饼', '辣椒', '小笼包', '粽子', '北京烤鸭', '酱油',
            '米饭', '面条', '汤圆', '豆浆', '珍珠奶茶', '筷子', '包子', '醋', '荔枝', '油条',
        ],
        history: [
            '长城', '丝绸之路', '秦始皇', '赤壁之战', '造纸术', '郑和', '大运河', '孔子', '武则天', '科举',
            '唐朝', '宋朝', '活字印刷术', '张骞', '成吉思汗', '甲骨文', '都江堰', '马可·波罗', '孙中山', '玄奘',
        ],
        places: [
            '故宫', '西湖', '桂林', '香港', '敦煌', '长江', '黄山', '泰山', '上海', '西安',
            '九寨沟', '珠穆朗玛峰', '天坛', '颐和园', '黄河', '苏州园林', '布达拉宫', '青海湖', '澳门', '哈尔滨',
        ],
        nature: [
            '大熊猫', '竹子', '金鱼', '牡丹', '台风', '金丝猴', '丹顶鹤', '梅花', '银杏', '荷花',
            '老虎', '萤火虫', '蚕', '雪豹', '彩虹', '沙漠', '珊瑚', '燕子', '蝴蝶', '鲸',
        ],
        culture: [
            '京剧', '春节', '书法', '武术', '麻将', '风筝', '中秋节', '端午节', '旗袍', '二胡',
            '围棋', '红包', '剪纸', '瓷器', '生肖', '舞狮', '皮影戏', '汉服', '中国结', '太极拳',
        ],
        science: [
            '月球', '地震', '指南针', '高速铁路', '算盘', '火药', '太阳', '睡眠', '火山', '恐龙',
            '机器人', '维生素', '太阳能', '地球', '火星', '血型', '记忆', '电池', '互联网', '疫苗',
        ],
    },
    ko: {
        food: [
            '김치', '떡볶이', '비빔밥', '불고기', '냉면', '라면', '김밥', '삼계탕', '떡국', '된장',
            '고추장', '식혜', '떡', '커피', '빙수', '미역국', '만두', '송편', '젓가락', '잡채',
        ],
        history: [
            '세종대왕', '이순신', '훈민정음', '고구려', '신라', '백제', '조선', '고려', '거북선', '팔만대장경',
            '단군', '장영실', '신사임당', '정약용', '광개토대왕', '허준', '직지심체요절', '측우기', '안중근', '유관순',
        ],
        places: [
            '제주도', '경복궁', '한라산', '부산', '경주', '북한산', '한강', '독도', '설악산', '불국사',
            '창덕궁', '숭례문', '울릉도', '지리산', '해운대', '수원화성', '백두산', '석굴암', '전주한옥마을', '남대문시장',
        ],
        nature: [
            '무궁화', '진돗개', '호랑이', '벚꽃', '까치', '소나무', '반달가슴곰', '장마', '갯벌', '진달래',
            '두루미', '고래', '반딧불이', '은행나무', '제비', '수달', '무지개', '나비', '태풍', '인삼',
        ],
        culture: [
            '한글', '한복', '판소리', '한옥', '태권도', '설날', '추석', '씨름', '윷놀이', '온돌',
            '탈춤', '사물놀이', '가야금', '돌잔치', 'K-pop', '해녀', '찜질방', '아리랑', '단오', '고려청자',
        ],
        science: [
            '달', '지진', '태양', '화산', '잠', '공룡', '로봇', '비타민', '화성', '지구',
            '혈액형', '기억', '전지', '인터넷', '백신', '반도체', '번개', '누리호', '고속철도', '나침반',
        ],
    },
    en: {
        food: [
            'Chocolate', 'Tea', 'Pizza', 'Honey', 'Sandwich', 'Ice cream', 'Popcorn', 'Cheese', 'Pancake', 'Hamburger',
            'Sushi', 'Bread', 'Olive oil', 'Potato', 'Maple syrup', 'Breakfast', 'Pasta', 'Coffee', 'Tomato', 'Salt',
        ],
        history: [
            'Titanic', 'Great Wall of China', 'Cleopatra', 'Industrial Revolution', 'Vikings', 'Magna Carta', 'Apollo 11', 'Marie Curie', 'Ancient Rome', 'Printing press',
            'Abraham Lincoln', 'Stonehenge', 'Silk Road', 'Wright brothers', 'William Shakespeare', 'Rosetta Stone', 'Amelia Earhart', 'Great Fire of London', 'Olympic Games', 'Black Death',
        ],
        places: [
            'Grand Canyon', 'London', 'Venice', 'New York City', 'Mount Everest', 'Iceland', 'Sahara', 'Yellowstone National Park', 'Paris', 'Amazon rainforest',
            'Niagara Falls', 'Great Barrier Reef', 'Scotland', 'Golden Gate Bridge', 'Machu Picchu', 'Antarctica', 'Tower Bridge', 'Hawaii', 'Central Park', 'Kyoto',
        ],
        nature: [
            'Octopus', 'Honey bee', 'Giant panda', 'Oak', 'Rainbow', 'Emperor penguin', 'Butterfly', 'Blue whale', 'Cactus', 'Owl',
            'Elephant', 'Hurricane', 'Wolf', 'Sunflower', 'Coral reef', 'Dolphin', 'Aurora', 'Hedgehog', 'Snow', 'Giraffe',
        ],
        culture: [
            'Jazz', 'Halloween', 'Sherlock Holmes', 'The Beatles', 'Christmas tree', 'Ballet', 'Chess', 'Film', 'Origami', 'Thanksgiving',
            'Piano', 'Cricket', 'Comic book', 'Museum', 'Guitar', 'Afternoon tea', 'Carnival', 'Photography', 'Marathon', 'Yoga',
        ],
        science: [
            'Moon', 'Sleep', 'Dinosaur', 'Gravity', 'Volcano', 'Robot', 'Vaccine', 'Mars', 'Memory', 'Earthquake',
            'Telescope', 'Solar power', 'Dream', 'Electric car', 'Penicillin', 'Black hole', 'Internet', 'Clock', 'DNA', 'Light-emitting diode',
        ],
    },
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** The topic of a category on `day` ("2027-01-02"), or null. */
export const topicForDay = (language, category, day) => {
    const topics = TOPICS[language]?.[category];
    const number = Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
    if (!topics || !Number.isFinite(number)) return null;
    return topics[number % topics.length];
};
