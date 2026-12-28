import fs from 'node:fs';
import path from 'node:path';
import {
  ChapterFileSchema,
  TestFileSchema,
  type ChapterFile,
  type TestFile,
} from '../server/schemas/content.js';

const ROOT = process.cwd();
const CHAPTERS_DIR = path.join(ROOT, 'server-data', 'chapters');
const TESTS_DIR = path.join(ROOT, 'server-data', 'tests');

function readJsonFiles(dir: string): { file: string; data: unknown }[] {
  const entries = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
  return entries.map((file) => {
    const raw = fs.readFileSync(path.join(dir, file), 'utf8');
    return { file, data: JSON.parse(raw) as unknown };
  });
}

function main() {
  const chapterEntries = readJsonFiles(CHAPTERS_DIR);
  const testEntries = readJsonFiles(TESTS_DIR);

  const chapters: ChapterFile[] = chapterEntries.map(({ file, data }) => {
    const parsed = ChapterFileSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Chapter JSON không hợp lệ (${file}):\n${parsed.error.message}`,
      );
    }
    return parsed.data;
  });

  const testFiles: TestFile[] = testEntries.map(({ file, data }) => {
    const parsed = TestFileSchema.safeParse(data);
    if (!parsed.success) {
      throw new Error(
        `Test JSON không hợp lệ (${file}):\n${parsed.error.message}`,
      );
    }
    return parsed.data;
  });

  const chapterCodes = new Set<string>();
  const lessonIds = new Set<string>();
  const testCodes = new Set<string>();
  const questionCodes = new Set<string>();

  let totalLessons = 0;
  let totalQuizQuestions = 0;
  let totalChapterTestQuestions = 0;

  for (const tf of testFiles) {
    for (const test of tf.tests) {
      if (testCodes.has(test.code)) {
        throw new Error(`Trùng test.code: ${test.code}`);
      }
      testCodes.add(test.code);

      if (test.testType === 'quiz') {
        totalQuizQuestions += test.questions.length;
      } else if (test.testType === 'chapter_test') {
        totalChapterTestQuestions += test.questions.length;
      }

      for (const q of test.questions) {
        if (questionCodes.has(q.code)) {
          throw new Error(`Trùng question.code: ${q.code}`);
        }
        questionCodes.add(q.code);
      }
    }
  }

  for (const ch of chapters) {
    if (chapterCodes.has(ch.code)) {
      throw new Error(`Trùng chapter.code: ${ch.code}`);
    }
    chapterCodes.add(ch.code);

    if (!testCodes.has(ch.chapterTestCode)) {
      throw new Error(
        `chapterTestCode "${ch.chapterTestCode}" của "${ch.code}" không tồn tại trong server-data/tests/.`,
      );
    }

    totalLessons += ch.lessons.length;
    for (const lesson of ch.lessons) {
      if (lessonIds.has(lesson.id)) {
        throw new Error(`Trùng lesson.id: ${lesson.id}`);
      }
      lessonIds.add(lesson.id);

      if (!testCodes.has(lesson.quizTestCode)) {
        throw new Error(
          `quizTestCode "${lesson.quizTestCode}" của bài "${lesson.id}" không tồn tại trong server-data/tests/.`,
        );
      }
    }
  }

  if (chapters.length !== 7) {
    throw new Error(`Kỳ vọng 7 chương/chuyên đề, nhận được ${chapters.length}.`);
  }
  if (totalLessons !== 25) {
    throw new Error(`Kỳ vọng 25 bài học, nhận được ${totalLessons}.`);
  }
  if (totalQuizQuestions !== 125) {
    throw new Error(
      `Kỳ vọng 125 câu quiz nhanh, nhận được ${totalQuizQuestions}.`,
    );
  }
  if (totalChapterTestQuestions !== 70) {
    throw new Error(
      `Kỳ vọng 70 câu test chương, nhận được ${totalChapterTestQuestions}.`,
    );
  }

  console.log(
    `OK: ${chapters.length} chương/chuyên đề, ${totalLessons} bài học, ${totalQuizQuestions} câu quiz, ${totalChapterTestQuestions} câu test chương (${testCodes.size} bộ đề, ${questionCodes.size} câu hỏi).`,
  );
}

main();
