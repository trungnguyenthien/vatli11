import type { BilingualText, PublicQuestion, TestItem } from './schemas/content.js';

export const SUBMIT_GRACE_SEC = 45;
export const DEFAULT_PASS_SCORE = 5.0;

export interface QuestionOrderItem {
  code: string;
  optionOrder: number[];
}

export interface GradedQuestionResult {
  code: string;
  selectedIndex: number | null;
  correctIndex: number | null;
  isCorrect: boolean;
  explanation: BilingualText;
}

export interface GradeAttemptResult {
  rightCount: number;
  totalCount: number;
  score: number;
  passScore: number;
  passed: boolean;
  gradingDetail: GradedQuestionResult[];
}

function fisherYatesShuffle<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildQuestionOrder(test: TestItem): QuestionOrderItem[] {
  const orderedQuestions = fisherYatesShuffle(test.questions);
  return orderedQuestions.map((q) => ({
    code: q.code,
    optionOrder: fisherYatesShuffle(q.options.map((o) => o.index)),
  }));
}

export function materializePublicQuestions(
  test: TestItem,
  order: QuestionOrderItem[] | null | undefined,
): PublicQuestion[] {
  const byCode = new Map(test.questions.map((q) => [q.code, q]));

  if (!Array.isArray(order) || order.length === 0) {
    return test.questions.map((q) => ({
      code: q.code,
      sortOrder: q.sortOrder,
      type: q.type,
      points: q.points,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      options: q.options,
    }));
  }

  const out: PublicQuestion[] = [];
  for (const item of order) {
    const q = byCode.get(item.code);
    if (!q) continue;
    const optByIdx = new Map(q.options.map((o) => [o.index, o]));
    const orderedOptions = Array.isArray(item.optionOrder) && item.optionOrder.length === q.options.length
      ? item.optionOrder
          .map((idx) => optByIdx.get(idx))
          .filter((o): o is NonNullable<typeof o> => o !== undefined)
      : q.options;

    out.push({
      code: q.code,
      sortOrder: q.sortOrder,
      type: q.type,
      points: q.points,
      prompt: q.prompt,
      imageUrl: q.imageUrl,
      options: orderedOptions.length === q.options.length ? orderedOptions : q.options,
    });
  }

  return out;
}

export function gradeAttemptAnswers(
  test: TestItem,
  answers: Record<string, number>,
  passScore: number | null | undefined,
): GradeAttemptResult {
  const effectivePassScore =
    typeof passScore === 'number' && Number.isFinite(passScore)
      ? passScore
      : DEFAULT_PASS_SCORE;

  let rightCount = 0;
  const gradingDetail: GradedQuestionResult[] = test.questions.map((q) => {
    const hasAnswer = Object.prototype.hasOwnProperty.call(answers, q.code);
    const rawVal = hasAnswer ? answers[q.code] : null;
    const selectedIndex =
      typeof rawVal === 'number' && Number.isInteger(rawVal) && rawVal >= 0
        ? rawVal
        : null;

    const correctIndex =
      typeof q.answerKey.correctIndex === 'number'
        ? q.answerKey.correctIndex
        : null;

    const isCorrect =
      selectedIndex !== null && correctIndex !== null && selectedIndex === correctIndex;
    if (isCorrect) rightCount++;

    return {
      code: q.code,
      selectedIndex,
      correctIndex,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const totalCount = test.questions.length;
  const score =
    totalCount > 0
      ? Math.round((rightCount / totalCount) * test.maxScore * 100) / 100
      : 0;

  return {
    rightCount,
    totalCount,
    score,
    passScore: effectivePassScore,
    passed: score >= effectivePassScore,
    gradingDetail,
  };
}
