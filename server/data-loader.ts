import fs from 'node:fs';
import path from 'node:path';
import {
  ChapterFileSchema,
  TestFileSchema,
  type ChapterFile,
  type ChapterSummary,
  type PublicTestItem,
  type TestItem,
} from './schemas/content.js';

const DATA_ROOT = path.join(process.cwd(), 'server-data');
const CHAPTERS_DIR = path.join(DATA_ROOT, 'chapters');
const TESTS_DIR = path.join(DATA_ROOT, 'tests');

interface DataCache {
  chaptersByCode: Map<string, ChapterFile>;
  chapterList: ChapterFile[];
  summaries: ChapterSummary[];
  testsByCode: Map<string, TestItem>;
  publicTestsByCode: Map<string, PublicTestItem>;
  testChapterCodeByTestCode: Map<string, string>;
}

let cache: DataCache | null = null;

function loadAllData(): DataCache {
  if (cache) return cache;

  const chaptersByCode = new Map<string, ChapterFile>();
  const chapterList: ChapterFile[] = [];
  const testsByCode = new Map<string, TestItem>();
  const publicTestsByCode = new Map<string, PublicTestItem>();
  const testChapterCodeByTestCode = new Map<string, string>();

  const testFiles = fs
    .readdirSync(TESTS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const file of testFiles) {
    const raw = fs.readFileSync(path.join(TESTS_DIR, file), 'utf8');
    const parsed = TestFileSchema.parse(JSON.parse(raw));
    for (const test of parsed.tests) {
      testsByCode.set(test.code, test);
      testChapterCodeByTestCode.set(test.code, parsed.chapterCode);
      publicTestsByCode.set(test.code, {
        code: test.code,
        chapterId: test.chapterId,
        lessonCode: test.lessonCode,
        testType: test.testType,
        title: test.title,
        timeLimitSec: test.timeLimitSec,
        maxScore: test.maxScore,
        questions: test.questions.map((q) => ({
          code: q.code,
          sortOrder: q.sortOrder,
          type: q.type,
          points: q.points,
          prompt: q.prompt,
          imageUrl: q.imageUrl,
          options: q.options,
        })),
      });
    }
  }

  const chapterFiles = fs
    .readdirSync(CHAPTERS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const file of chapterFiles) {
    const raw = fs.readFileSync(path.join(CHAPTERS_DIR, file), 'utf8');
    const parsed = ChapterFileSchema.parse(JSON.parse(raw));
    chaptersByCode.set(parsed.code, parsed);
    chapterList.push(parsed);
  }

  chapterList.sort((a, b) => a.sortOrder - b.sortOrder);

  const summaries: ChapterSummary[] = chapterList.map((ch) => {
    const chapterTest = testsByCode.get(ch.chapterTestCode);
    return {
      id: ch.id,
      code: ch.code,
      kind: ch.kind,
      romanNumeral: ch.romanNumeral,
      sortOrder: ch.sortOrder,
      color: ch.color,
      icon: ch.icon,
      title: ch.title,
      description: ch.description,
      chapterTestCode: ch.chapterTestCode,
      chapterTestMeta: {
        questionCount: chapterTest ? chapterTest.questions.length : 0,
        timeLimitSec: chapterTest ? chapterTest.timeLimitSec : null,
      },
      lessons: ch.lessons.map((l) => ({
        id: l.id,
        displayNo: l.displayNo,
        sortOrder: l.sortOrder,
        title: l.title,
        simKey: l.simKey,
        quizTestCode: l.quizTestCode,
      })),
    };
  });

  cache = {
    chaptersByCode,
    chapterList,
    summaries,
    testsByCode,
    publicTestsByCode,
    testChapterCodeByTestCode,
  };
  return cache;
}

export function listChapterSummaries(): ChapterSummary[] {
  return loadAllData().summaries;
}

export function getChapterContent(chapterCode: string): ChapterFile | null {
  return loadAllData().chaptersByCode.get(chapterCode) ?? null;
}

export function getTestWithAnswers(testCode: string): TestItem | null {
  return loadAllData().testsByCode.get(testCode) ?? null;
}

export function getPublicTest(testCode: string): PublicTestItem | null {
  return loadAllData().publicTestsByCode.get(testCode) ?? null;
}

export function isValidChapterCode(code: string): boolean {
  return loadAllData().chaptersByCode.has(code);
}

export function isValidTestCode(code: string): boolean {
  return loadAllData().testsByCode.has(code);
}

export function getChapterCodeForTest(testCode: string): string | null {
  return loadAllData().testChapterCodeByTestCode.get(testCode) ?? null;
}

export function listPublicTestsForChapter(chapterCode: string): PublicTestItem[] {
  const data = loadAllData();
  const out: PublicTestItem[] = [];
  for (const [testCode, chCode] of data.testChapterCodeByTestCode.entries()) {
    if (chCode === chapterCode) {
      const pub = data.publicTestsByCode.get(testCode);
      if (pub) out.push(pub);
    }
  }
  return out;
}
