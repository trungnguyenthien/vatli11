import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {
  ChapterFileSchema,
  TestFileSchema,
  type ChapterCode,
  type ChapterFile,
  type TestFile,
  type TestItem,
} from '../server/schemas/content.js';

interface LegacyQuestion {
  q: string;
  o: string[];
  a: number;
  e: string;
  en?: [string, string[], string];
}

interface LegacyExample {
  q: string;
  hint: string;
  sol: string;
  en?: [string, string, string];
}

interface LegacyLesson {
  id: string;
  no?: number;
  title: string;
  sim: string;
  goal: string;
  html: string;
  en?: {
    title?: string;
    sum?: string;
    vocab?: [string, string][];
    html?: string;
  };
  ex: LegacyExample[];
  quiz: LegacyQuestion[];
}

interface LegacyChapter {
  id: number;
  kind?: string;
  rn?: string;
  color: string;
  icon: string;
  title: string;
  en?: string;
  desc: string;
  lessons: LegacyLesson[];
  test: {
    time: number;
    qs: LegacyQuestion[];
  };
}

const ROOT = process.cwd();
const JS_DIR = path.join(ROOT, 'public', 'js');
const CHAPTERS_OUT = path.join(ROOT, 'server-data', 'chapters');
const TESTS_OUT = path.join(ROOT, 'server-data', 'tests');

const LEGACY_FILES = [
  'data1.js',
  'data2.js',
  'data3.js',
  'data4.js',
  'data5.js',
  'data6.js',
  'data7.js',
  'en_know.js',
  'en_ex.js',
  'en_quiz.js',
];

const SLIDES_BASE = 'https://phungnhatanh.github.io/vatli11/';

const AIEX_BY_LESSON: Record<string, string[]> = {
  '1.1': ['docs/ai_b1.pdf', 'docs/ai_b3.pdf'],
  '1.3': ['docs/ai_b5.pdf'],
  '1.4': ['docs/ai_b6.pdf'],
  '2.1': ['docs/ai_b8.pdf'],
  '2.2': ['docs/ai_b11.pdf'],
  '2.3': ['docs/ai_b12.pdf'],
  '2.4': ['docs/ai_b13.pdf'],
};

function slidesUrlForLesson(lessonId: string): string {
  const [aStr, bStr] = lessonId.split('.');
  const a = Number(aStr);
  if (a >= 5) {
    return `${SLIDES_BASE}bai_giang/ChuyenDe${a - 4}_Bai${bStr}_song_ngu.pptx`;
  }
  return `${SLIDES_BASE}bai_giang/Chuong${a}_Bai${bStr}_song_ngu.pptx`;
}

function mapChapterMeta(c: LegacyChapter): {
  code: ChapterCode;
  kind: 'chapter' | 'topic';
  romanNumeral: 'I' | 'II' | 'III' | null;
  sortOrder: number;
} {
  if (c.kind === 'cd' || c.id >= 5) {
    const idx = c.id - 4;
    const rnMap: Record<number, 'I' | 'II' | 'III'> = { 1: 'I', 2: 'II', 3: 'III' };
    return {
      code: `cd${idx}` as ChapterCode,
      kind: 'topic',
      romanNumeral: (c.rn as 'I' | 'II' | 'III') || rnMap[idx] || null,
      sortOrder: c.id,
    };
  }
  return {
    code: `ch${c.id}` as ChapterCode,
    kind: 'chapter',
    romanNumeral: null,
    sortOrder: c.id,
  };
}

function mapQuestions(
  qs: LegacyQuestion[],
  codePrefix: string,
  pointsEach: number,
) {
  return qs.map((q, idx) => ({
    code: `${codePrefix}-q${idx + 1}`,
    sortOrder: idx + 1,
    type: 'mcq' as const,
    points: pointsEach,
    prompt: {
      vi: q.q,
      en: q.en?.[0] ?? null,
    },
    imageUrl: null,
    options: q.o.map((optVi, optIdx) => ({
      index: optIdx,
      vi: optVi,
      en: q.en?.[1]?.[optIdx] ?? null,
    })),
    answerKey: {
      correctIndex: q.a,
    },
    explanation: {
      vi: q.e,
      en: q.en?.[2] ?? null,
    },
  }));
}

function main() {
  const missing = LEGACY_FILES.filter(
    (file) => !fs.existsSync(path.join(JS_DIR, file)),
  );
  if (missing.length > 0) {
    console.log(
      `Bỏ qua chuyển đổi: các tệp nguồn cũ không còn trong public/js/ (${missing.join(', ')}).`,
    );
    return;
  }

  const sandbox: Record<string, unknown> = {
    CH: [] as LegacyChapter[],
    F: (a: string, b: string) =>
      `<span class="fr"><span>${a}</span><span>${b}</span></span>`,
    SQ: (x: string) => `√<span class="ov">${x}</span>`,
    FM: (x: string, note?: string) =>
      `<div class="fm">${x}${note ? `<small>${note}</small>` : ''}</div>`,
    Q: (q: string, o: string[], a: number, e: string): LegacyQuestion => ({
      q,
      o,
      a,
      e,
    }),
  };
  sandbox.window = sandbox;

  const ctx = vm.createContext(sandbox);
  for (const file of LEGACY_FILES) {
    const code = fs.readFileSync(path.join(JS_DIR, file), 'utf8');
    vm.runInContext(code, ctx, { filename: file });
  }

  const legacyChapters = sandbox.CH as LegacyChapter[];
  fs.mkdirSync(CHAPTERS_OUT, { recursive: true });
  fs.mkdirSync(TESTS_OUT, { recursive: true });

  for (const c of legacyChapters) {
    const meta = mapChapterMeta(c);
    const chapterTestCode = `${meta.code}-test`;

    const lessons = c.lessons.map((l, lessonIdx) => {
      const quizTestCode = `${meta.code}-l${l.id}-quiz`;
      return {
        id: l.id,
        displayNo: typeof l.no === 'number' ? l.no : null,
        sortOrder: lessonIdx + 1,
        title: {
          vi: l.title,
          en: l.en?.title ?? null,
        },
        goal: {
          vi: l.goal,
          en: null,
        },
        simKey: l.sim,
        quizTestCode,
        slidesUrl: slidesUrlForLesson(l.id),
        pdfUrls: AIEX_BY_LESSON[l.id] ?? [],
        knowledgeHtml: {
          vi: l.html,
          en: l.en?.html ?? null,
        },
        summaryEn: l.en?.sum ?? null,
        vocab: (l.en?.vocab ?? []).map(([vi, en]) => ({ vi, en })),
        examples: l.ex.map((ex, exIdx) => ({
          id: `${l.id}-ex${exIdx + 1}`,
          sortOrder: exIdx + 1,
          question: {
            vi: ex.q,
            en: ex.en?.[0] ?? null,
          },
          hint: {
            vi: ex.hint,
            en: ex.en?.[1] ?? null,
          },
          solution: {
            vi: ex.sol,
            en: ex.en?.[2] ?? null,
          },
        })),
      };
    });

    const chapterObj: ChapterFile = ChapterFileSchema.parse({
      schemaVersion: '1.0',
      id: c.id,
      code: meta.code,
      kind: meta.kind,
      romanNumeral: meta.romanNumeral,
      sortOrder: meta.sortOrder,
      color: c.color,
      icon: c.icon,
      title: {
        vi: c.title,
        en: c.en ?? null,
      },
      description: {
        vi: c.desc,
        en: null,
      },
      chapterTestCode,
      lessons,
    });

    const tests: TestItem[] = [
      ...c.lessons.map((l) => {
        const quizTestCode = `${meta.code}-l${l.id}-quiz`;
        const displayLabel =
          meta.kind === 'topic' && typeof l.no === 'number'
            ? `CĐ ${meta.romanNumeral} - Bài ${l.no}`
            : `Bài ${l.id}`;
        return {
          code: quizTestCode,
          chapterId: c.id,
          lessonCode: l.id,
          testType: 'quiz' as const,
          title: {
            vi: `Kiểm tra nhanh ${displayLabel}`,
            en: `Quick Quiz ${displayLabel}`,
          },
          timeLimitSec: null,
          maxScore: 10,
          questions: mapQuestions(l.quiz, `${meta.code}-l${l.id}`, 2),
        };
      }),
      {
        code: chapterTestCode,
        chapterId: c.id,
        lessonCode: null,
        testType: 'chapter_test' as const,
        title: {
          vi:
            meta.kind === 'topic'
              ? `Kiểm tra Chuyên đề ${meta.romanNumeral}: ${c.title}`
              : `Kiểm tra Chương ${c.id}: ${c.title}`,
          en:
            meta.kind === 'topic'
              ? `Topic ${meta.romanNumeral} Test: ${c.en ?? c.title}`
              : `Chapter ${c.id} Test: ${c.en ?? c.title}`,
        },
        timeLimitSec: (c.test.time || 12) * 60,
        maxScore: 10,
        questions: mapQuestions(c.test.qs, `${meta.code}-test`, 1),
      },
    ];

    const testFileObj: TestFile = TestFileSchema.parse({
      schemaVersion: '1.0',
      chapterId: c.id,
      chapterCode: meta.code,
      tests,
    });

    const chapterPath = path.join(CHAPTERS_OUT, `${meta.code}.json`);
    const testPath = path.join(TESTS_OUT, `${meta.code}-tests.json`);

    fs.writeFileSync(chapterPath, JSON.stringify(chapterObj, null, 2) + '\n', 'utf8');
    fs.writeFileSync(testPath, JSON.stringify(testFileObj, null, 2) + '\n', 'utf8');
    console.log(
      `Đã tạo ${meta.code}.json (${chapterObj.lessons.length} bài) và ${meta.code}-tests.json (${testFileObj.tests.length} bộ đề).`,
    );
  }
}

main();
