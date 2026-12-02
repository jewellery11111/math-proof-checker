// v2 e2e 验收（计划 ③b Task 5）：浏览器里真跑一遍全链路 UI → 服务端 → 引擎 → 真 z3。
// 步骤序列与语义以 API 级走查（apps/server/test/cad-walkthrough-api.test.ts）为参照——
// 那份测试已钉死例 2 的服务端判定结果，本文件只把同样的步骤搬到 UI 上驱动。
// 稳定性约定：选择器一律 data-testid / 可访问名 / 精确文本，不依赖样式类与坐标；
// 等待靠 Playwright 自动等待（断言即等待），z3 判定步骤的 expect 局部放大 timeout。
import { test, expect, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { getV2Exercise } from '../packages/curriculum-real/src/exercises-v2';

// 例 2（闭区间套求公共点）：标题来自占位题注册表，与 UI 主界面按钮文案同源，
// 避免测试里硬编码一份会漂移的题目名
const NESTED = getV2Exercise('app-nested-common')!;

// z3 门控（Review Focus #5）：判定核心（判断语句 CAD 判绿）依赖真求解器，
// z3 缺席时 skip 而非假红。探测方式与 server 侧 checker-child 同一约定
//（Z3_PATH 透传一致，否则会出现「探测说有、子进程说无」的错位）
const hasZ3 = spawnSync(process.env.Z3_PATH ?? 'z3', ['--version'], { timeout: 10_000 }).status === 0;

/** 右栏 prop-list 中名为 name 的命题条目（名字用精确文本，防止 N 撞上 Iₙ.init 的子串） */
function propItem(page: Page, name: string) {
  return page.getByTestId('prop-list').locator('li.v2-prop-item')
    .filter({ has: page.getByText(name, { exact: true }) });
}

test('例 2 全程 UI 走查：构造 → 命题 → 判断（真 z3 判绿+CAD✓）→ 定理函数 → 证毕', async ({ page }) => {
  // 真 z3 判定是本用例的验收核心，缺席即跳过（占位断言不写——skip 信息已说明原因）
  test.skip(!hasZ3, '本机无 z3：真求解器全程走查跳过（非失败，CI 兼容）');
  // 全程含一次真 z3 CAD 判定与一次证毕审计，留足余量（默认 60s 偏紧）
  test.setTimeout(120_000);

  await page.goto('/');

  // —— 进题：主界面点例 2 ——
  await page.getByRole('button', { name: NESTED.title }).click();
  await expect(page.getByText('题干')).toBeVisible();
  await expect(page.getByText(NESTED.statementZh)).toBeVisible();

  const submit = () => page.getByTestId('step-form-submit').click();

  // —— 句 1 构造：ints Iₙ=[0,1/n]（Iₙ.init 黄色性质由引擎自动生成）——
  await page.getByTestId('sentense-select').selectOption('构造');
  await page.getByLabel('类型词').selectOption('ints');
  await page.getByLabel('变量名').fill('Iₙ');
  await page.getByLabel('初值(=)').fill('[0,1/n]');
  await submit();
  // 提交被接受（账本推进）才继续：既是正确性断言，也是防「两步并发乱序」的序栅栏
  await expect(propItem(page, 'Iₙ.init')).toHaveCount(1, { timeout: 15_000 });

  // —— 句 2 命题声明：lem N = ∀ℕ n, Iₙ₊₁⊂Iₙ（此例无声明组）——
  await page.getByTestId('sentense-select').selectOption('命题声明');
  await page.getByLabel('命题名').fill('N');
  await page.getByLabel('公式').fill('∀ℕ n, Iₙ₊₁⊂Iₙ');
  await submit();
  await expect(propItem(page, 'N')).toHaveCount(1, { timeout: 15_000 });

  // —— 句 3 判断：Iₙ.init ⟹ N，真 z3 CAD 判定——N 升绿 + cad-verified 角标（验收核心）——
  await page.getByTestId('sentense-select').selectOption('判断');
  await page.getByRole('checkbox', { name: 'Iₙ.init' }).check();
  await page.getByLabel('结论').selectOption('N');
  await submit();
  // z3 判定秒级：timeout 放大到 30s，断言本身即等待，不 hardcode sleep
  const nItem = propItem(page, 'N');
  await expect(nItem).toHaveCount(1);
  await expect(nItem.locator('.dot-green')).toBeVisible({ timeout: 30_000 });
  await expect(nItem).toContainText('CAD✓');

  // —— 句 4 定理函数：a = 闭区间套定理(ints Iₙ)，前提 N——a.r 继承绿——
  await page.getByTestId('sentense-select').selectOption('定理函数');
  // 定理下拉用专用 testid：getByLabel('定理') 会同时命中句式下拉（label 文本含选中项「定理函数」）
  await page.getByTestId('theorem-select').selectOption({ label: '闭区间套定理' });
  await page.getByLabel('参数').fill('ints Iₙ');
  await page.getByLabel('输出变量').fill('a');
  // 函数型前提已是复选多选（终审 Important #1）：勾选序即 premises 数组序，本步单前提 N；
  // exact 防止子串命中 Iₙ.init 的「init」
  await page.getByRole('checkbox', { name: 'N', exact: true }).check();
  await submit();
  await expect(propItem(page, 'a.r').locator('.dot-green')).toBeVisible({ timeout: 30_000 });

  // —— 证毕：结论组（∀ℕ n, a∈Iₙ）与 a.r 输出模板同形 → OK_PROVED，「证明完成」横幅 ——
  await page.getByTestId('qed-btn').click();
  await expect(page.locator('.v2-done-banner')).toContainText('证明完成', { timeout: 30_000 });
});

test('软键盘冒烟：命题表单公式框聚焦后点 ∀，符号落在光标处', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: NESTED.title }).click();
  await expect(page.getByText('题干')).toBeVisible();

  // 命题声明句式的「公式」框是文本框（软键盘可安全持有 selection 的目标）
  await page.getByTestId('sentense-select').selectOption('命题声明');
  const formula = page.getByLabel('公式');
  await formula.click(); // 点击即聚焦：软键盘靠 document 级 focusin 追踪最近聚焦文本框
  await page.getByTestId('soft-key-∀').click();
  // 空框光标在 0，插入后值恰为 ∀；「以 ∀ 开头」的断言顺带覆盖 React 受控值同步成功
  await expect(formula).toHaveValue(/^∀/);
});
