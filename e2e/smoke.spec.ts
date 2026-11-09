// e2e 冒烟：完整做题路径（数据从题库导入，计划 Task 21）
import { test, expect } from '@playwright/test';
import { EXERCISES } from '../packages/curriculum-real/src/exercises';

const E9 = EXERCISES.find((e) => e.id === 'app-sup-unique')!;

test('E9 前三步全绿，随后白名单外引用报红', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: E9.title }).click();
  await expect(page.getByText('当前目标：')).toBeVisible();

  const submitStep = async (templateId: string, slots: Record<string, string>) => {
    await page.locator('select').selectOption(templateId);
    const inputs = page.locator('.slots input');
    const values = Object.values(slots);
    for (let i = 0; i < values.length; i++) {
      await inputs.nth(i).fill(values[i]!);
    }
    await page.getByRole('button', { name: '提交本句' }).click();
  };

  // 前三步：取任意 A / s₁ / s₂
  for (const step of E9.referenceSteps.slice(0, 3)) {
    await submitStep(step.templateId, step.slots);
    await expect(page.locator('.step-block.step-ok').last()).toBeVisible();
  }

  // 白名单外引用（柯西准则）→ 红色反馈含中文消息
  await submitStep('cite_theorem', { thm: 'cauchy_criterion', args: 'A', claim: 's₂=s₁' });
  await expect(page.locator('.step-block.step-error').last()).toBeVisible();
  await expect(page.getByText(/不在本题白名单中/).first()).toBeVisible();
});
