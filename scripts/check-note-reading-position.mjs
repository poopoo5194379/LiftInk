/* eslint-disable @typescript-eslint/explicit-function-return-type -- Regression runner uses JavaScript. */
import assert from 'node:assert/strict'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { _electron as electron, expect } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'

const parent = await realpath(tmpdir())
const root = await mkdtemp(join(parent, 'liftink-reading-position-'))
const executablePath = process.env.LIFTINK_TEST_PACKAGED_EXE
const source = join(root, 'Reading fixture.pdf')
const markdown = join(root, 'Long Markdown.md')
let app, page
const launch = async (pdf) => {
  app = await electron.launch({
    executablePath, args: [...(executablePath ? [] : ['.']), ...(pdf ? ['--open-pdf', pdf] : [])],
    env: { ...process.env, LIFTINK_TEST_DATA_DIR: join(root, 'library') }
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(7500)
  await (await app.browserWindow(page)).evaluate((window) => window.setContentSize(1330, 850))
}
const button = (name) => page.getByRole('button', { name, exact: true })
const canvas = () => page.locator('.editor-canvas')
const paper = (index) => canvas().locator('.editor-paper').nth(index)
const status = () => page.locator('.editor-statusbar')
const offset = (index) => paper(index).evaluate((sheet) => Math.round(
  sheet.parentElement.getBoundingClientRect().top - sheet.getBoundingClientRect().top
))
const scrollToPage = (index, withinPage) => paper(index).evaluate((sheet, amount) => {
  const scroller = sheet.parentElement
  scroller.scrollTop += sheet.getBoundingClientRect().top - scroller.getBoundingClientRect().top + amount
}, withinPage)
const reopen = async (title) => {
  await button('返回上一页').click()
  await page.locator('button.note-card, button.recent-file-row').filter({ hasText: title }).first().click()
}
const paste = (scrollAfterPaste) => page.locator('.editor-view').evaluate(async (editor, pageIndex) => {
  const fixture = document.createElement('canvas')
  fixture.width = 100
  fixture.height = 65
  const context = fixture.getContext('2d')
  context.fillStyle = pageIndex == null ? '#086a9a' : '#823650'
  context.fillRect(0, 0, fixture.width, fixture.height)
  const png = await new Promise((resolve) => fixture.toBlob(resolve, 'image/png'))
  const transfer = new DataTransfer()
  transfer.items.add(new File([png], 'fixture.png', { type: 'image/png' }))
  editor.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }))
  if (pageIndex != null) {
    const scroll = editor.querySelector('.editor-canvas')
    const sheet = scroll.children[pageIndex]
    scroll.scrollTop += sheet.getBoundingClientRect().top - scroll.getBoundingClientRect().top + 180
  }
}, scrollAfterPaste)

try {
  const pdf = await PDFDocument.create()
  for (let index = 0; index < 4; index++) pdf.addPage([600, 920]).drawText(`Page ${index + 1}`)
  await writeFile(source, await pdf.save())
  await writeFile(markdown, Array.from({ length: 95 }, (_, index) => `Paragraph ${index + 1} of the note.`).join('\n\n'), 'utf8')
  await launch()
  await button('导入 PDF/图片').click()
  await page.locator('.import-workspace input[type=file]').setInputFiles(source)
  await expect(paper(3)).toBeAttached()
  await button('放大画布').click()
  await expect(status()).toContainText('125%')
  const pageNumber = page.getByRole('spinbutton', { name: '页码', exact: true })
  await pageNumber.fill('5')
  await pageNumber.press('Enter')
  assert(await pageNumber.evaluate((input) => input.validity.rangeOverflow))
  await expect(status()).toContainText('第 1 / 4 页')
  await pageNumber.fill('3')
  await pageNumber.press('Enter')
  await expect(status()).toContainText('第 3 / 4 页')
  await expect.poll(async () => Math.abs(await offset(2))).toBeLessThan(4)
  await scrollToPage(2, 360)
  await expect(status()).toContainText('第 3 / 4 页')
  const before = await offset(2)
  assert(before > 300)
  const pointer = await paper(2).locator('svg.editor-live-canvas').evaluate((sheet) => {
    const point = new DOMPoint(385, 480).matrixTransform(sheet.getScreenCTM())
    return { x: point.x, y: point.y }
  })
  await page.mouse.move(pointer.x, pointer.y)
  await paste(null)
  const image = paper(2).locator('svg.editor-live-canvas image')
  await expect(image).toBeVisible()
  await expect(paper(0).locator('svg.editor-live-canvas image')).toHaveCount(0)
  assert(Math.abs(Number(await image.getAttribute('x')) - 385) < 2)
  assert(Math.abs(Number(await image.getAttribute('y')) - 480) < 2)
  assert(await image.evaluate((img) => img.getBoundingClientRect().top >=
    img.closest('.editor-canvas').getBoundingClientRect().top - 2))
  await reopen('Reading fixture')
  await expect(status()).toContainText('第 3 / 4 页')
  await expect(status()).toContainText('125%')
  await expect.poll(async () => Math.abs((await offset(2)) - before)).toBeLessThan(4)
  await page.mouse.move(10, 10)
  await paste(1)
  await expect(paper(2).locator('svg.editor-live-canvas image')).toHaveCount(2)
  await expect(paper(1).locator('svg.editor-live-canvas image')).toHaveCount(0)
  await page.getByLabel('笔记标题').fill('Annotated PDF')
  await expect(status()).toContainText('第 2 / 4 页')
  const beforeRestart = await offset(1)
  await app.close()
  await launch(process.platform === 'win32' ? source : undefined)
  if (process.platform !== 'win32') await page.locator('button.note-card').filter({ hasText: 'Annotated PDF' }).first().click()
  await expect(page.getByLabel('笔记标题')).toHaveValue('Annotated PDF')
  await expect(status()).toContainText('第 2 / 4 页')
  await expect.poll(async () => Math.abs((await offset(1)) - beforeRestart)).toBeLessThan(4)
  const count = await page.evaluate(async () => (await window.liftInk.loadNoteIndex()).value.filter((note) => note.kind === 'pdf').length)
  assert.equal(count, 1)

  const viewportHeight = await canvas().evaluate((element) => element.clientHeight)
  await scrollToPage(2, 100 - viewportHeight)
  await expect(status()).toContainText('第 2 / 4 页')
  const edge = await paper(2).locator('svg.editor-live-canvas').evaluate((sheet) => {
    const width = sheet.viewBox.baseVal.width
    const point = new DOMPoint(width - 15, 30).matrixTransform(sheet.getScreenCTM())
    return { x: point.x, y: point.y, width }
  })
  await page.mouse.move(edge.x, edge.y)
  await paste(null)
  const edgeImage = paper(2).locator('svg.editor-live-canvas image').last()
  await expect(paper(2).locator('svg.editor-live-canvas image')).toHaveCount(3)
  await expect(paper(1).locator('svg.editor-live-canvas image')).toHaveCount(0)
  assert(Math.abs(Number(await edgeImage.getAttribute('x')) + Number(await edgeImage.getAttribute('width')) - edge.width) < 2)

  await button('返回上一页').click()
  await button('导入 PDF/图片').click()
  await page.locator('.import-workspace input[type=file]').setInputFiles(markdown)
  const textScroll = page.locator('.markdown-scroll')
  await expect(page.getByLabel('Markdown 正文')).toContainText('Paragraph 95')
  const textBefore = await textScroll.evaluate((element) => { element.scrollTop = 850; return element.scrollTop })
  assert(textBefore > 800)
  await reopen('Long Markdown')
  await expect.poll(async () => Math.abs((await textScroll.evaluate((element) => element.scrollTop)) - textBefore)).toBeLessThan(1)

  await button('返回上一页').click()
  await button('新建思维导图').click()
  await page.getByLabel('内容标题').fill('Map position')
  await button('保存到未分类').click()
  const mapCard = page.locator('button.note-card, button.recent-file-row').filter({ hasText: 'Map position' }).first()
  await mapCard.click()
  await button('放大导图').click()
  const mapSize = page.locator('.mindmap-size')
  const mapView = await mapSize.getAttribute('style')
  await expect(button('重置导图视图')).toHaveText('115%')
  await button('返回').click()
  await mapCard.click()
  await expect(button('重置导图视图')).toHaveText('115%')
  await expect(mapSize).toHaveAttribute('style', mapView)
  console.log('Page number navigation and bounds, cursor paste at zoom, clipboard target during scroll, and reading positions passed.')
} finally {
  await app?.close()
  const target = await realpath(root)
  if (dirname(target) === parent && basename(target).startsWith('liftink-reading-position-'))
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
