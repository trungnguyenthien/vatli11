import assert from 'node:assert/strict';
import {
  evaluateChapterUnlocks,
  type ChapterMetaInput,
  type RequiredTestInput,
} from '../server/unlock.js';

const chapters: ChapterMetaInput[] = [
  { code: 'ch1', id: 1, title: 'Chương 1: Dao động', sortOrder: 1 },
  { code: 'ch2', id: 2, title: 'Chương 2: Sóng', sortOrder: 2 },
  { code: 'ch3', id: 3, title: 'Chương 3: Điện trường', sortOrder: 3 },
  { code: 'ch4', id: 4, title: 'Chương 4: Dòng điện', sortOrder: 4 },
];

// 1. ch1 luôn mở, ch2 khóa khi thiếu bài bắt buộc ở ch1
{
  const requiredTests: RequiredTestInput[] = [
    { chapterCode: 'ch1', testCode: 'ch1-test', title: 'Kiểm tra Chương 1', passScore: 6, sortOrder: 1 },
  ];
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests,
    bestScores: new Map([['ch1:ch1-test', 5.5]]),
    overrides: new Map(),
  });
  assert.equal(res[0].unlocked, true);
  assert.equal(res[0].completed, false);
  assert.equal(res[0].missingTests.length, 1);
  assert.equal(res[1].unlocked, false);
  assert.equal(res[1].blockingChapterCode, 'ch1');
  assert.equal(res[1].blockingMissingTests[0].testCode, 'ch1-test');
  assert.equal(res[1].blockingMissingTests[0].bestScore, 5.5);
}

// 2. ch2 mở khi đạt đủ bài bắt buộc ở ch1
{
  const requiredTests: RequiredTestInput[] = [
    { chapterCode: 'ch1', testCode: 'ch1-l1-quiz', title: 'Quiz 1.1', passScore: 5, sortOrder: 1 },
    { chapterCode: 'ch1', testCode: 'ch1-test', title: 'Kiểm tra Chương 1', passScore: 6, sortOrder: 2 },
  ];
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests,
    bestScores: new Map([
      ['ch1:ch1-l1-quiz', 5],
      ['ch1:ch1-test', 6],
    ]),
    overrides: new Map(),
  });
  assert.equal(res[0].completed, true);
  assert.equal(res[1].unlocked, true);
  assert.equal(res[1].completed, true); // 0 bài bắt buộc -> tự hoàn thành
  assert.equal(res[2].unlocked, true); // ch2 mở & 0 bài bắt buộc -> ch3 mở theo
}

// 3. Chain lock qua chương trung gian có 0 bài bắt buộc
{
  const requiredTests: RequiredTestInput[] = [
    { chapterCode: 'ch1', testCode: 'ch1-test', title: 'Kiểm tra Chương 1', passScore: 5, sortOrder: 1 },
    // ch2 có 0 bài bắt buộc
    { chapterCode: 'ch3', testCode: 'ch3-test', title: 'Kiểm tra Chương 3', passScore: 5, sortOrder: 1 },
  ];
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests,
    bestScores: new Map(),
    overrides: new Map(),
  });
  assert.equal(res[0].unlocked, true);
  assert.equal(res[0].completed, false);
  assert.equal(res[1].unlocked, false);
  assert.equal(res[1].blockingChapterCode, 'ch1');
  assert.equal(res[2].unlocked, false); // không được vượt qua ch1 nhờ ch2 rỗng
  assert.equal(res[2].blockingChapterCode, 'ch1');
  assert.equal(res[2].blockingMissingTests[0].testCode, 'ch1-test');
  assert.equal(res[3].unlocked, false);
  assert.equal(res[3].blockingChapterCode, 'ch1');
}

// 4. teacher_override mở thẳng chương được chỉ định
{
  const requiredTests: RequiredTestInput[] = [
    { chapterCode: 'ch1', testCode: 'ch1-test', title: 'Kiểm tra Chương 1', passScore: 5, sortOrder: 1 },
  ];
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests,
    bestScores: new Map(),
    overrides: new Map([['ch3', 'teacher_override']]),
  });
  assert.equal(res[1].unlocked, false);
  assert.equal(res[2].unlocked, true);
  assert.equal(res[2].overrideReason, 'teacher_override');
  assert.equal(res[3].unlocked, true); // ch3 đã mở & 0 bài bắt buộc -> ch4 mở
}

// 5. grandfathered giữ mở dù giáo viên tăng passScore ở chương trước
{
  const requiredTests: RequiredTestInput[] = [
    { chapterCode: 'ch1', testCode: 'ch1-test', title: 'Kiểm tra Chương 1', passScore: 9, sortOrder: 1 },
  ];
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests,
    bestScores: new Map([['ch1:ch1-test', 6]]),
    overrides: new Map([['ch2', 'grandfathered']]),
  });
  assert.equal(res[0].completed, false);
  assert.equal(res[1].unlocked, true);
  assert.equal(res[1].overrideReason, 'grandfathered');
  assert.equal(res[2].unlocked, true);
}

// 6. Không có bài bắt buộc nào ở bất kỳ chương nào -> tất cả đều mở
{
  const res = evaluateChapterUnlocks({
    chapters,
    requiredTests: [],
    bestScores: new Map(),
    overrides: new Map(),
  });
  assert.ok(res.every((r) => r.unlocked && r.completed));
}

// 7. Sort theo sortOrder không phụ thuộc thứ tự input
{
  const shuffled = [chapters[3], chapters[1], chapters[2], chapters[0]];
  const res = evaluateChapterUnlocks({
    chapters: shuffled,
    requiredTests: [],
    bestScores: new Map(),
    overrides: new Map(),
  });
  assert.deepEqual(
    res.map((r) => r.chapterCode),
    ['ch1', 'ch2', 'ch3', 'ch4'],
  );
}

console.log('✓ All 7 unlock evaluation tests passed.');
