import { normalizeChineseScript, normalizeInterfaceLanguageCode, normalizeLanguageCode } from '../constants/languages';

// The reader guide's sample pages (components/Guide/ReaderGuide.js): one short
// story per learning language, written for the guide, plus the reader's help
// for it — the word's meaning and the sentence translation — in every
// interface language, so the guide shows at once with no lookup.
//
// Every page has the same shape, so one timeline plays on all of them:
// 7 sentences in 4 paragraphs (GUIDE_PARAGRAPHS), the word to tap in sentence
// 3, the sentence to hold is the last one. Word ids are "sentence:word".
//
// glosses[interfaceLanguage]: pos, sense, note (dictionary panel), bar (the
// pinned translation of sentence 3). A missing language falls back to English
// (Korean for the English page).

export const GUIDE_PARAGRAPHS = [[0, 1], [2, 3], [4, 5], [6]];
export const GUIDE_BAR_SENTENCE = 2;
export const GUIDE_HOLD_SENTENCE = 6;
// Listening reads the first four sentences.
export const GUIDE_LISTEN_SENTENCES = 4;

const PAGES = {
    ko: {
        font: 'krSerif',
        joiner: ' ',
        chapter: '1장',
        bookTitle: '바다에서 온 편지',
        sentences: [
            ['작은', '바닷가', '마을에', '한', '소녀가', '살았습니다.'],
            ['소녀는', '매일', '아침', '모래사장을', '걸었습니다.'],
            ['어느', '날,', '소녀는', '모래', '위에서', '반짝이는', '병', '하나를', '발견했습니다.'],
            ['병', '안에는', '오래된', '편지가', '들어', '있었습니다.'],
            ['편지에는', '이렇게', '쓰여', '있었습니다.'],
            ['“바다', '건너편에서', '누군가', '당신을', '기다리고', '있어요.”'],
            ['편지를', '읽자마자', '소녀의', '가슴이', '두근거리기', '시작했습니다.'],
        ],
        levels: { '1:3': 'easy', '2:5': 'mid', '2:8': 'mid', '3:2': 'easy', '5:1': 'mid', '6:1': 'hard', '6:4': 'hard' },
        word: '2:8',
        wordLabel: '발견했습니다',
        holdLabel: '편지를',
        dictHead: '발견하다',
        dictReading: 'bal-gyeon-ha-da',
        dictExtra: '發見',
        glosses: {
            en: {
                pos: 'verb',
                sense: 'to discover; to find something for the first time',
                note: 'In this sentence: past tense, polite — “found”',
                bar: 'One day, the girl found a shiny bottle on the sand.',
            },
            zh: {
                pos: '动词',
                sense: '发现；（第一次）找到',
                note: '在这句里：过去时、敬体 ——“发现了”',
                bar: '有一天，女孩在沙滩上发现了一个闪闪发光的瓶子。',
            },
            'zh-Hant': {
                pos: '動詞',
                sense: '發現；（第一次）找到',
                note: '在這句裡：過去式、敬語 ——「發現了」',
                bar: '有一天，女孩在沙灘上發現了一個閃閃發光的瓶子。',
            },
            fr: {
                pos: 'verbe',
                sense: 'découvrir ; trouver quelque chose pour la première fois',
                note: 'Dans cette phrase : passé, forme polie — « a trouvé »',
                bar: 'Un jour, la jeune fille a trouvé une bouteille scintillante sur le sable.',
            },
            es: {
                pos: 'verbo',
                sense: 'descubrir; encontrar algo por primera vez',
                note: 'En esta oración: pasado, forma cortés — «encontró»',
                bar: 'Un día, la niña encontró una botella brillante en la arena.',
            },
            ar: {
                pos: 'فعل',
                sense: 'اكتشف؛ وجد شيئًا لأول مرة',
                note: 'في هذه الجملة: صيغة الماضي المهذّبة — «وجدت»',
                bar: 'ذات يوم، وجدت الفتاة زجاجة لامعة على الرمل.',
            },
            mn: {
                pos: 'үйл үг',
                sense: 'нээх; анх удаа олох',
                note: 'Энэ өгүүлбэрт: өнгөрсөн цаг, хүндэтгэлийн хэлбэр — «олжээ»',
                bar: 'Нэгэн өдөр охин элсэн дээрээс гялалзсан лонх олжээ.',
            },
            vi: {
                pos: 'động từ',
                sense: 'phát hiện; tìm thấy lần đầu',
                note: 'Trong câu này: thì quá khứ, thể lịch sự — “đã tìm thấy”',
                bar: 'Một ngày nọ, cô bé tìm thấy một chiếc chai lấp lánh trên bãi cát.',
            },
            th: {
                pos: 'คำกริยา',
                sense: 'ค้นพบ; พบสิ่งใดเป็นครั้งแรก',
                note: 'ในประโยคนี้: อดีตกาล รูปสุภาพ — “พบ”',
                bar: 'วันหนึ่ง เด็กสาวพบขวดแวววาวใบหนึ่งบนผืนทราย',
            },
            id: {
                pos: 'verba',
                sense: 'menemukan; mendapati sesuatu untuk pertama kali',
                note: 'Dalam kalimat ini: bentuk lampau, sopan — “menemukan”',
                bar: 'Suatu hari, gadis itu menemukan sebuah botol berkilau di atas pasir.',
            },
            ru: {
                pos: 'глагол',
                sense: 'обнаружить; найти что-то впервые',
                note: 'В этом предложении: прошедшее время, вежливая форма — «нашла»',
                bar: 'Однажды девочка нашла на песке блестящую бутылку.',
            },
            ja: {
                pos: '動詞',
                sense: '発見する；初めて見つける',
                note: 'この文では過去・丁寧形 ——「見つけました」',
                bar: 'ある日、少女は砂の上で光る瓶を一つ見つけました。',
            },
            pt: {
                pos: 'verbo',
                sense: 'descobrir; encontrar algo pela primeira vez',
                note: 'Nesta frase: passado, forma polida — “encontrou”',
                bar: 'Um dia, a menina encontrou uma garrafa brilhante na areia.',
            },
        },
    },
    en: {
        font: 'latinSerif',
        joiner: ' ',
        chapter: 'Chapter 1',
        bookTitle: 'The Letter from the Sea',
        sentences: [
            ['There', 'was', 'once', 'a', 'girl', 'who', 'lived', 'in', 'a', 'small', 'town', 'by', 'the', 'sea.'],
            ['Every', 'morning', 'she', 'walked', 'along', 'the', 'sandy', 'shore.'],
            ['One', 'day,', 'she', 'spotted', 'a', 'glittering', 'bottle', 'half', 'buried', 'in', 'the', 'sand.'],
            ['Inside', 'was', 'an', 'old', 'letter,', 'its', 'paper', 'soft', 'and', 'yellow.'],
            ['The', 'letter', 'said', 'only', 'this:'],
            ['“Someone', 'across', 'the', 'sea', 'is', 'waiting', 'for', 'you.”'],
            ['The', 'moment', 'she', 'read', 'it,', 'her', 'heart', 'began', 'to', 'race.'],
        ],
        levels: { '1:7': 'easy', '2:3': 'mid', '2:5': 'mid', '2:8': 'mid', '6:1': 'mid', '6:9': 'hard' },
        word: '2:5',
        wordLabel: 'glittering',
        holdLabel: 'The',
        dictHead: 'glitter',
        dictReading: '/ˈɡlɪt.ər/',
        dictExtra: 'B2',
        glosses: {
            ko: {
                pos: '동사',
                sense: '반짝반짝 빛나다',
                note: '이 문장에서는 -ing 형태로 ‘반짝이는’이라는 뜻의 형용사처럼 쓰였어요',
                bar: '어느 날, 소녀는 모래에 반쯤 묻힌 반짝이는 병을 발견했어요.',
            },
            zh: {
                pos: '动词',
                sense: '闪闪发光',
                note: '在这句里用 -ing 形式，当形容词用：“闪闪发光的”',
                bar: '有一天，她发现沙子里半埋着一个闪闪发光的瓶子。',
            },
            'zh-Hant': {
                pos: '動詞',
                sense: '閃閃發光',
                note: '在這句裡用 -ing 形式，當形容詞用：「閃閃發光的」',
                bar: '有一天，她發現沙子裡半埋著一個閃閃發光的瓶子。',
            },
            fr: {
                pos: 'verbe',
                sense: 'scintiller, briller par éclats',
                note: 'Ici à la forme -ing, employé comme adjectif : « scintillante »',
                bar: 'Un jour, elle a repéré une bouteille scintillante à moitié enfouie dans le sable.',
            },
            es: {
                pos: 'verbo',
                sense: 'brillar, destellar',
                note: 'Aquí en forma -ing, usado como adjetivo: «reluciente»',
                bar: 'Un día, vio una botella reluciente medio enterrada en la arena.',
            },
            ar: {
                pos: 'فعل',
                sense: 'يتلألأ، يلمع',
                note: 'هنا بصيغة -ing، تُستعمل صفةً: «متلألئة»',
                bar: 'ذات يوم، لمحت زجاجة متلألئة نصف مدفونة في الرمل.',
            },
            mn: {
                pos: 'үйл үг',
                sense: 'гялалзах, гялтганах',
                note: 'Энд -ing хэлбэрээр тэмдэг нэр шиг хэрэглэгдэж: «гялалзсан»',
                bar: 'Нэгэн өдөр тэр элсэнд хагас булагдсан гялалзсан лонх олж харав.',
            },
            vi: {
                pos: 'động từ',
                sense: 'lấp lánh, long lanh',
                note: 'Ở đây dùng dạng -ing như tính từ: “lấp lánh”',
                bar: 'Một ngày nọ, cô nhìn thấy một chiếc chai lấp lánh bị vùi nửa chừng trong cát.',
            },
            th: {
                pos: 'คำกริยา',
                sense: 'ระยิบระยับ, เป็นประกาย',
                note: 'ในประโยคนี้ใช้รูป -ing แบบคำคุณศัพท์: “ที่ระยิบระยับ”',
                bar: 'วันหนึ่ง เธอเหลือบเห็นขวดระยิบระยับใบหนึ่งจมทรายอยู่ครึ่งใบ',
            },
            id: {
                pos: 'verba',
                sense: 'berkilauan, gemerlap',
                note: 'Di sini dalam bentuk -ing, dipakai sebagai adjektiva: “berkilauan”',
                bar: 'Suatu hari, ia melihat sebuah botol berkilauan yang setengah terkubur di pasir.',
            },
            ru: {
                pos: 'глагол',
                sense: 'сверкать, блестеть',
                note: 'Здесь в форме -ing, в роли прилагательного: «сверкающая»',
                bar: 'Однажды она заметила сверкающую бутылку, наполовину зарытую в песок.',
            },
            ja: {
                pos: '動詞',
                sense: 'きらきら輝く',
                note: 'この文では -ing 形で形容詞のように使われ、「きらきら光る」の意味',
                bar: 'ある日、彼女は砂に半分埋まったきらきら光る瓶を見つけました。',
            },
            pt: {
                pos: 'verbo',
                sense: 'cintilar, reluzir',
                note: 'Aqui na forma -ing, usado como adjetivo: “reluzente”',
                bar: 'Um dia, ela avistou uma garrafa reluzente meio enterrada na areia.',
            },
        },
    },
    zh: {
        font: 'hanSerif',
        joiner: '',
        chapter: '第一章',
        bookTitle: '海上来的信',
        sentences: [
            ['海边', '的', '小镇', '上', '住着', '一个', '女孩。'],
            ['她', '每天', '早上', '都', '去', '沙滩', '散步。'],
            ['有一天，', '她', '在', '沙子', '里', '发现', '了', '一个', '闪闪发光', '的', '瓶子。'],
            ['瓶子', '里', '有', '一', '封', '旧', '信。'],
            ['信', '上', '只', '写着', '一句话：'],
            ['“海', '的', '那边，', '有人', '在', '等', '你。”'],
            ['她', '一', '读完', '信，', '心', '就', '怦怦直跳。'],
        ],
        levels: { '1:5': 'easy', '2:5': 'mid', '2:8': 'hard', '3:4': 'mid', '6:6': 'hard' },
        word: '2:5',
        wordLabel: '发现',
        holdLabel: '她',
        dictHead: '发现',
        dictReading: 'fāxiàn',
        dictExtra: 'HSK 2',
        // The same page for a reader set to Traditional characters.
        traditional: {
            chapter: '第一章',
            bookTitle: '海上來的信',
            sentences: [
                ['海邊', '的', '小鎮', '上', '住著', '一個', '女孩。'],
                ['她', '每天', '早上', '都', '去', '沙灘', '散步。'],
                ['有一天，', '她', '在', '沙子', '裡', '發現', '了', '一個', '閃閃發光', '的', '瓶子。'],
                ['瓶子', '裡', '有', '一', '封', '舊', '信。'],
                ['信', '上', '只', '寫著', '一句話：'],
                ['「海', '的', '那邊，', '有人', '在', '等', '你。」'],
                ['她', '一', '讀完', '信，', '心', '就', '怦怦直跳。'],
            ],
            wordLabel: '發現',
            dictHead: '發現',
        },
        glosses: {
            en: {
                pos: 'verb',
                sense: 'to discover; to find',
                note: 'Here with 了: the finding is done — “found”',
                bar: 'One day, she found a glittering bottle in the sand.',
            },
            ko: {
                pos: '동사',
                sense: '발견하다, 찾아내다',
                note: '여기서는 了와 함께 ‘발견했다’는 완료의 뜻이에요',
                bar: '어느 날, 그녀는 모래 속에서 반짝이는 병 하나를 발견했어요.',
            },
            fr: {
                pos: 'verbe',
                sense: 'découvrir ; trouver',
                note: 'Ici avec 了 : la découverte est accomplie — « a trouvé »',
                bar: 'Un jour, elle a trouvé dans le sable une bouteille scintillante.',
            },
            es: {
                pos: 'verbo',
                sense: 'descubrir; encontrar',
                note: 'Aquí con 了: el hallazgo ya ocurrió — «encontró»',
                bar: 'Un día, encontró en la arena una botella reluciente.',
            },
            ar: {
                pos: 'فعل',
                sense: 'اكتشف؛ وجد',
                note: 'هنا مع 了: تمّ الاكتشاف — «وجدت»',
                bar: 'ذات يوم، وجدت في الرمل زجاجة متلألئة.',
            },
            mn: {
                pos: 'үйл үг',
                sense: 'нээх; олох',
                note: 'Энд 了-тэй: олох үйл дууссан — «олсон»',
                bar: 'Нэгэн өдөр тэр элсэн дотроос гялалзсан лонх олов.',
            },
            vi: {
                pos: 'động từ',
                sense: 'phát hiện; tìm thấy',
                note: 'Ở đây đi với 了: việc tìm thấy đã xong — “đã tìm thấy”',
                bar: 'Một ngày nọ, cô tìm thấy trong cát một chiếc chai lấp lánh.',
            },
            th: {
                pos: 'คำกริยา',
                sense: 'ค้นพบ; พบ',
                note: 'ในที่นี้มี 了: การพบเกิดขึ้นแล้ว — “พบแล้ว”',
                bar: 'วันหนึ่ง เธอพบขวดระยิบระยับใบหนึ่งในทราย',
            },
            id: {
                pos: 'verba',
                sense: 'menemukan',
                note: 'Di sini dengan 了: penemuannya sudah terjadi — “menemukan”',
                bar: 'Suatu hari, ia menemukan sebuah botol berkilauan di dalam pasir.',
            },
            ru: {
                pos: 'глагол',
                sense: 'обнаружить; найти',
                note: 'Здесь с 了: находка уже состоялась — «нашла»',
                bar: 'Однажды она нашла в песке сверкающую бутылку.',
            },
            ja: {
                pos: '動詞',
                sense: '発見する；見つける',
                note: 'ここでは 了 とともに、見つけたことが完了 ——「見つけた」',
                bar: 'ある日、彼女は砂の中にきらきら光る瓶を見つけました。',
            },
            pt: {
                pos: 'verbo',
                sense: 'descobrir; encontrar',
                note: 'Aqui com 了: a descoberta já aconteceu — “encontrou”',
                bar: 'Um dia, ela encontrou na areia uma garrafa reluzente.',
            },
        },
    },
};

export const GUIDE_PAGE_LANGUAGES = Object.keys(PAGES);

/**
 * The sample page for a learning language, with its help in the interface
 * language. Chinese follows the reader's script setting.
 */
export const getGuidePage = (targetLanguage, interfaceLanguage, chineseScript) => {
    const target = normalizeLanguageCode(targetLanguage);
    const base = PAGES[target] ?? PAGES.ko;
    const page = target === 'zh' && normalizeChineseScript(chineseScript) === 'zh-Hant' && base.traditional
        ? { ...base, ...base.traditional }
        : base;
    const ui = normalizeInterfaceLanguageCode(interfaceLanguage);
    const fallback = target === 'en' ? 'ko' : 'en';
    return {
        ...page,
        target,
        gloss: page.glosses[ui] ?? page.glosses[fallback],
    };
};
