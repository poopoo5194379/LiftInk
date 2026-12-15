/* eslint-disable @typescript-eslint/explicit-function-return-type -- Regression runner uses JavaScript. */
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import { createServer } from 'vite'

const server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false } })
try {
  const { InkInput } = await server.ssrLoadModule('/src/renderer/src/editor/inkInput.ts')
  const first = { x: 0, y: 0, time: 0, pressure: 0.5 }
  const run = (follow, speed, jitter) => {
    const input = new InkInput(first, 1, 0.35, true, follow)
    for (let i = 1; i <= 16; i++) input.add({
      x: speed * i, y: i % 2 ? jitter : -jitter, time: i * 8, pressure: 0.5
    })
    return input
  }
  const steady = run(0, 0.5, 0.6).finish()
  const responsive = run(100, 0.5, 0.6).finish()
  assert(Math.abs(steady.at(-1).y) < Math.abs(responsive.at(-1).y))
  const steadyFast = run(0, 10, 0).finish().at(-1)
  const responsiveFast = run(100, 10, 0)
  const committed = responsiveFast.finish()
  assert(steadyFast.x > 150 && committed.at(-1).x > steadyFast.x)
  assert.equal(committed.at(-1).pressure, first.pressure)
  const preview = responsiveFast.preview({ x: 168, y: 0, time: 134, pressure: 0.95 })
  assert.equal(preview.at(-1).x, 168)
  assert.equal(preview.at(-1).pressure, 0.5)
  assert.deepEqual(responsiveFast.finish(), committed)
  assert.deepEqual(responsiveFast.preview({ x: 160, y: 20, time: 134, pressure: 0.5 }), committed)
  assert.equal(responsiveFast.finish({ x: 170, y: 0, time: 137, pressure: 0 }).at(-1).x, 170)
  console.log('One Euro response, pressure, bounded preview-only prediction and pen-up endpoint passed.')
} finally {
  await server.close()
}

const temp = await realpath(tmpdir())
const root = await mkdtemp(join(temp, 'liftink-writing-settings-'))
const executablePath = process.env.LIFTINK_TEST_PACKAGED_EXE
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
let app, page
const launch = async () => {
  app = await electron.launch({
    executablePath, args: executablePath ? [] : ['.'],
    env: { ...process.env, LIFTINK_TEST_DATA_DIR: root }
  })
  page = await app.firstWindow()
}
const button = (name) => page.getByRole('button', { name, exact: true })
const category = (name) => page.getByRole('navigation', { name: '设置分类' }).getByRole('button', { name })
const editShortcut = (name) => page.getByRole('button', { name: new RegExp(`^修改${name}快捷键`) })

try {
  await launch()
  await button('设置').click()
  await category(/^快捷键/).click()
  await editShortcut('橡皮擦').click()
  await page.keyboard.press('p')
  await expect(page.getByRole('region', { name: '快捷键设置' }).getByRole('status')).toHaveText('这个快捷键已用于「钢笔」。')
  await page.keyboard.press('r')
  await expect(editShortcut('橡皮擦')).toContainText('R')
  await editShortcut('页面大小橡皮擦').click()
  await page.keyboard.press('Shift+r')
  await expect(editShortcut('页面大小橡皮擦')).toContainText('Shift + R')
  await editShortcut('新建笔记').click()
  await page.keyboard.press(`${mod}+Shift+l`)
  await expect(editShortcut('新建笔记')).toContainText('Shift + L')

  await category(/^书写体验/).click()
  const slider = page.getByRole('slider', { name: '跟笔强度' })
  await slider.fill('95')
  await expect(slider).toHaveValue('95')
  const testPad = page.getByRole('img', { name: '书写测试画布' })
  await testPad.scrollIntoViewIfNeeded()
  const box = await testPad.boundingBox()
  assert(box)
  await page.mouse.move(box.x + 30, box.y + 35)
  await page.mouse.down()
  await page.mouse.move(box.x + 125, box.y + 65, { steps: 12 })
  await page.mouse.up()
  await expect(testPad.locator('path')).toHaveCount(1)
  await page.getByRole('checkbox', { name: '速度自适应' }).uncheck()
  await expect(slider).toHaveCount(0)
  await expect(page.getByRole('slider', { name: /^笔迹平滑/ })).toBeEnabled()
  await page.getByRole('checkbox', { name: '速度自适应' }).check()
  await slider.fill('95')

  await button('返回首页').click()
  await page.keyboard.press(`${mod}+n`)
  await expect(page.getByLabel('笔记标题')).toHaveCount(0)
  await page.keyboard.press(`${mod}+Shift+l`)
  await expect(page.getByLabel('笔记标题')).toBeVisible()
  await page.keyboard.press('e')
  await expect(button('橡皮擦')).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('r')
  await expect(button('橡皮擦')).toHaveAttribute('aria-pressed', 'true')
  await expect(button('橡皮大小 24 像素')).toBeVisible()
  await page.keyboard.press('Shift+e')
  await expect(button('橡皮大小 24 像素')).toBeVisible()
  await page.keyboard.press('Shift+r')
  await expect.poll(async () => Number(await page.locator('.editor-eraser-size').innerText())).toBeGreaterThan(24)
  await page.keyboard.press('Shift+r')
  await expect(button('橡皮大小 24 像素')).toBeVisible()
  await page.getByLabel('笔记标题').click()
  await page.keyboard.press('p')
  await expect(button('橡皮擦')).toHaveAttribute('aria-pressed', 'true')

  await app.close()
  await launch()
  await button('设置').click()
  await category(/^书写体验/).click()
  await expect(page.getByRole('slider', { name: '跟笔强度' })).toHaveValue('95')
  await category(/^快捷键/).click()
  await expect(editShortcut('橡皮擦')).toContainText('R')
  await expect(editShortcut('页面大小橡皮擦')).toContainText('Shift + R')
  await button('恢复默认快捷键').click()
  await expect(editShortcut('橡皮擦')).toContainText('E')
  await expect(editShortcut('页面大小橡皮擦')).toContainText('Shift + E')
  console.log('Writing controls, test pad, shortcut conflict, live remap, typing, persistence and reset passed.')
} finally {
  await app?.close()
  const target = await realpath(root)
  if (dirname(target) === temp && basename(target).startsWith('liftink-writing-settings-'))
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
