import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { createTestContext, readManifest, runAction, runReply, runResolveUrl, runThread, runThreadList, runVote } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin, { commentBody, PAGE_SIZE, pageOf, parseTopicList, parseTopicPage, postUrl, readAnswer, siteTime, topicUrl } from '../src/index'

// Pages are built here in the shape of girlschannel.net's pages (December 2026) rather
// than copied, so the tests hold no one's comments.

const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []
const O = 'https://girlschannel.net'
const KEY = '6366156'
const thread = { type: 'thread', host: 'girlschannel.net', board: 'news', threadkey: KEY } as const
const md5 = (n: number) => n.toString(16).padStart(32, 'a')

const comment = (n: number, body = `comment ${n}`, votes: [number, number] = [n, 1]) => `
              <li class="comment-item" id="comment${n}">
                <p class="info">${n}.&nbsp;匿名&nbsp;<a href="/comment/${KEY}/${n}/" rel="nofollow">2026/12/11(金) 20:55:${String(n % 60).padStart(2, '0')}</a>&nbsp;
                ${n === 1 ? '' : `[<span num="${n}" md5="${md5(n)}" class="js-report">通報</span>]`}</p>
                <div class="body lv1">
                ${body}                </div>
                  <a href="/comment/${KEY}/${n}/?form=open" comment-num="${n}" class="btn btn-res js-res"><span class="icon-res"></span>返信</a>
               <div id="vbox${n}" class="topic-rate flc">
                  <div class="icon-rate-wrap icon-rate-wrap-plus">
                    <div class="counter">
                      <p>+${votes[0]}</p>
                    </div>
                    <div class="icon-rate icon-plus-btn" state=""><div class="btn-rate"><div></div></div></div>
                  </div>
                  <div style="width:46px;" class="gage flc"><div style="width:50%;" class="plus"></div><div style="width:50%;" class="minus"></div></div>
                  <div class="icon-rate-wrap icon-rate-wrap-minus">
                    <div class="counter">
                      <p>-${votes[1]}</p>
                    </div>
                    <div class="icon-rate icon-minus-btn" state=""><div class="btn-rate"><div></div></div></div>
                  </div>
                </div>              </li>`

const topicPage = (nums: number[], total: number, opts: { form?: boolean, title?: string } = {}) => `<!DOCTYPE HTML>
<html><head><title>${opts.title ?? '週末の雑談トピ'} | ガールズちゃんねる</title></head>
<body topicId="${KEY}">
<div class="wrap flc"><div class="main"><div class="topic-wrap">
  <ul class="breadcrumbs">
    <li itemprop="itemListElement" class="breadcrumb"><a href="/" itemprop="item"><span itemprop="name" class="icon-home">ガールズちゃんねる</span></a></li>
    <li itemprop="itemListElement" class="breadcrumb"><a href="/topics/category/realtime/" itemprop="item"><span itemprop="name">実況</span></a></li>
  </ul>
  <div class="head-area" style="padding-bottom: 10px;"><img src="https://up.gc-img.net/x_s.jpeg" width="100" height="100">
    <h1>
<!-- logly_title_begin -->
${opts.title ?? '週末の雑談トピ'}
<!-- logly_title_end --></h1>
    <p class="comment"><span class="icon-comment"></span><span>${total}コメント</span><span class="datetime">2026/12/13(日) 08:53</span></p>
  </div>
  <div class="body-area">
    <ul class="topic-comment">
${nums.map(n => comment(n)).join('\n')}
    </ul>
  </div>
  ${opts.form === false ? '' : `<form id="form" method="POST" action="/make_comment/${KEY}/" class="form-comment" enctype="multipart/form-data"></form>`}
  <div class="related"><p class="comment js-topic-comment"><span class="icon-comment"></span><span>47116コメント</span></p></div>
</div></div></div></body></html>`

const listItem = (key: string, title: string, comments: string, thumb = true) => `
        <li class="flc">
        <a href="/topics/${key}/">
            ${thumb ? `<img data-src="https://up.gc-img.net/post_img_web/2026/12/${key}_s.jpeg" width="60" height="60" class="img lazyload"/>` : ''}
    <div class="info">
        <div class="tag-wrap rank1"><span class="icon-tag"></span><p class="rank">1<span>位</span></p></div>
    <p class="comment">
        <span class="icon-comment"></span>
        ${comments}
            </p>
    </div>
    <p class="title">${title}</p>
        </a>
    </li>`

const listPage = (items: string[]) => `<!DOCTYPE HTML><html><body><div class="wrap flc"><div class="main"><div class="topic-list-wrap">
<ul class="topic-list">
${items.join('\n')}
</ul>
<div class="pager-area"></div>
</div></div></div></body></html>`

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)

test('the manifest declares the site, comments with an image, votes, reports and partial threads', () => {
  assert.ok(manifest, 'valid manifest')
  assert.deepEqual(manifest.domains, ['girlschannel.net'])
  assert.deepEqual(manifest.post, {
    reply: true,
    files: { types: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'], maxBytes: 5000000 },
    votes: ['up', 'down'],
    actions: [{ id: 'report', label: '通報', confirm: 'このコメントを通報しますか?' }],
  })
  assert.deepEqual(manifest.thread, { partial: true })
  assert.equal(manifest.login, undefined)
})

test('URLs resolve to the built-in keys; a topic takes the board of the list that showed it', async () => {
  const first = `<li itemprop="itemListElement" class="breadcrumb"><a href="/" itemprop="item"></a></li>
<li itemprop="itemListElement" class="breadcrumb"><a href="/topics/category/talk/" itemprop="item"><span itemprop="name">質問・雑談</span></a></li>`
  const ctx = createTestContext({ store: { boards: { '6367447': 'news' } }, routes: { [`${O}/comment/${KEY}/1/`]: first } })
  const resolve = (url: string) => runResolveUrl(plugin, url, ctx, domains)

  assert.deepEqual((await resolve(`${O}/`)).ref, { type: 'board', host: 'girlschannel.net', board: 'topics' })
  assert.deepEqual((await resolve(`${O}/rank/2/`)).ref, { type: 'board', host: 'girlschannel.net', board: 'topics' })
  assert.deepEqual((await resolve(`${O}/new/`)).ref, { type: 'board', host: 'girlschannel.net', board: 'topics' })
  assert.deepEqual((await resolve(`${O}/topics/category/news/2/`)).ref, { type: 'board', host: 'girlschannel.net', board: 'news' })
  assert.deepEqual((await resolve(`${O}/topics/6367447/`)).ref, { type: 'thread', host: 'girlschannel.net', board: 'news', threadkey: '6367447' })
  assert.equal(ctx.requests.length, 0, 'a known topic needs no request')

  // An unknown topic: the category its first comment's page names, looked up once.
  assert.deepEqual((await resolve(`${O}/topics/amp/${KEY}/`)).ref, { type: 'thread', host: 'girlschannel.net', board: 'talk', threadkey: KEY })
  assert.deepEqual((await resolve(`${O}/comment/${KEY}/600/`)).ref, { type: 'thread', host: 'girlschannel.net', board: 'talk', threadkey: KEY, res: 600 })
  const resOf = async (url: string) => { const { ref } = await resolve(url); return ref?.type === 'thread' ? ref.res : undefined }
  assert.equal(await resOf(`${O}/topics/${KEY}/3/`), 1001, 'a page opens at its first comment')
  assert.equal(await resOf(`${O}/topics/${KEY}/#comment12`), 12)
  assert.deepEqual(ctx.requests.map(r => r.url), [`${O}/comment/${KEY}/1/`])

  const missing = await resolve(`${O}/topics/123/`)
  assert.equal(missing.ref?.type === 'thread' && missing.ref.board, 'topics', 'no page: the ranking board')
  for (const url of [`${O}/help/`, `${O}/topics/search/?q=x`, 'https://example.com/topics/1/']) {
    assert.equal((await resolve(url)).ref, null, url)
  }

  assert.equal(plugin.buildUrl({ type: 'board', host: 'girlschannel.net', board: 'topics' }), `${O}/rank/`)
  assert.equal(plugin.buildUrl({ type: 'board', host: 'girlschannel.net', board: 'news' }), `${O}/topics/category/news`)
  assert.equal(plugin.buildUrl(thread), `${O}/topics/${KEY}/`)
  assert.equal(plugin.buildUrl({ ...thread, res: 12 }), `${O}/comment/${KEY}/12/`)
})

test('lists read the ranking or two category pages; category lists remember the board of their topics', async () => {
  const now = Date.UTC(2026, 11, 13, 0, 0, 0)
  const rank = listPage([
    listItem('6367149', '【実況・感想】 フィギュア &amp; GP', '<span>2831コメント</span>\n<span class="datetime">3分前</span>'),
    listItem('6366576', '近くのお寺で　募集', '<span>1180コメント</span><span class="datetime">2時間前</span>', false),
    listItem('6367149', 'duplicate', '<span>1コメント</span><span class="datetime">1秒前</span>'),
    listItem('6300000', 'no count', ''),
  ])
  const rows = parseTopicList(rank, now)
  assert.deepEqual(rows, [
    { threadkey: '6367149', title: '【実況・感想】 フィギュア & GP', resCount: 2831, updatedAt: now - 3 * 60000, thumbnail: 'https://up.gc-img.net/post_img_web/2026/12/6367149_s.jpeg' },
    { threadkey: '6366576', title: '近くのお寺で　募集', resCount: 1180, updatedAt: now - 2 * 3600000 },
  ])
  const category = (keys: string[]) => listPage(keys.map(k => listItem(k, `topic ${k}`, '<span>108コメント</span><span class="datetime">2026/12/13(日)08:48</span>')))
  assert.equal(parseTopicList(category(['1']))[0].updatedAt, Date.UTC(2026, 11, 12, 23, 48), 'Japan time')

  const ctx = createTestContext({
    routes: {
      [`${O}/rank/`]: rank,
      [`${O}/topics/category/news/`]: category(['11', '12']),
      [`${O}/topics/category/news/2/`]: category(['12', '13']),
    },
  })
  const ranked = await runThreadList(plugin, { type: 'board', host: 'girlschannel.net', board: 'topics' }, ctx)
  assert.equal(ranked.rows.length, 2)
  assert.deepEqual(ranked.warnings, [])
  assert.equal(ctx.storeData().boards, undefined, 'the ranking spans categories')

  const news = await runThreadList(plugin, { type: 'board', host: 'girlschannel.net', board: 'news' }, ctx)
  assert.deepEqual(news.rows.map(r => r.threadkey), ['11', '12', '13'])
  assert.deepEqual(ctx.storeData().boards, { 11: 'news', 12: 'news', 13: 'news' })
  assert.deepEqual(await plugin.getBoardInfo!({ type: 'board', host: 'girlschannel.net', board: 'news' }, ctx), { title: 'ニュース', noname: '匿名' })

  await assert.rejects(plugin.getThreadList({ type: 'board', host: 'girlschannel.net', board: 'xyz' }, ctx), /not.found/i)
})

test('a comment body keeps its text, anchors, image and quoted link as the built-in interpreter showed them', () => {
  assert.equal(commentBody(`
                明日は仕事です                `), '明日は仕事です')
  assert.equal(commentBody(`
                <span class="res-anchor">&gt;&gt;7</span>
<br>やめとけ &amp; <b>まじで</b>                `), '&gt;&gt;7<br>やめとけ & まじで')
  assert.equal(commentBody(`
                <!-- logly_body_begin -->1週間お疲れ様<br>
<br>
楽しく<div class="comment-img"><img class="lazyload" data-src="https://up.gc-img.net/post_img_web/2026/12/A.jpeg" width="400" alt="x"><noscript><img src="https://up.gc-img.net/post_img_web/2026/12/A.jpeg"/></noscript></div><!-- logly_body_end -->
                `), '1週間お疲れ様<br><br>楽しく<br>https://up.gc-img.net/post_img_web/2026/12/A.jpeg')
  assert.equal(commentBody(`
                <div class="comment-url">
  <div class="comment-url-head flc"><img class="lazyload" data-src="https://up.gc-img.net/b_28.jpeg" width="80" alt="t">
    <div class="comment-url-title"><a href="https://youtu.be/x?si=a&amp;b=1" target="_blank">【逮捕】&lt;記事&gt;</a><a href="https://youtu.be/x" target="_blank">youtu.be</a>
      <p>説明</p>
    </div>
  </div>
</div>これ`), '[【逮捕】&lt;記事&gt;](https://youtu.be/x?si=a&b=1)これ')
})

test('a topic page gives its comments, votes, report keys, total and title; gaps are deleted comments', () => {
  const data = parseTopicPage(topicPage([1, 2, 4, 5], 6), 1)
  assert.equal(data.title, '週末の雑談トピ')
  assert.equal(data.total, 6, 'the head\'s count, not a related topic\'s')
  assert.equal(data.archived, false)
  assert.deepEqual(data.posts.map(p => p.num), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(data.posts[0], {
    num: 1, name: '匿名', body: 'comment 1', dateText: '2026/12/11(金) 20:55:01', postedAt: Date.UTC(2026, 11, 11, 11, 55, 1), votes: { up: 1, down: 1 },
  })
  assert.equal(data.posts[1].postId, md5(2))
  assert.deepEqual(data.posts[1].votes, { up: 2, down: 1 })
  assert.deepEqual(data.posts[2], { num: 3, name: '', body: '', deleted: true })
  assert.deepEqual(data.posts[5], { num: 6, name: '', body: '', deleted: true }, 'up to the total on the last page')

  const second = parseTopicPage(topicPage([501, 503], 1200), 2)
  assert.deepEqual([second.posts[0].num, second.posts.length], [501, PAGE_SIZE], 'a full page before the last')
  assert.equal(parseTopicPage(topicPage([1], 1, { form: false }), 1).archived, true, 'no comment form: a past log')
  assert.equal(siteTime('2026/12/13(日) 08:40'), Date.UTC(2026, 11, 12, 23, 40))
  assert.deepEqual([pageOf(1), pageOf(500), pageOf(501), pageOf(10025)], [1, 1, 2, 21])
})

test('long topics load in parts: the first page on opening, the page of new comments on update, ranges as the reader scrolls', async () => {
  const total = 1203
  const ctx = createTestContext({
    routes: {
      [topicUrl(KEY)]: topicPage(range(1, 500), total),
      [topicUrl(KEY, 2)]: topicPage(range(501, 1000), total),
      [topicUrl(KEY, 3)]: topicPage(range(1001, total), total),
    },
  })
  let r = await runThread(plugin, thread, ctx)
  assert.deepEqual([r.page.posts.length, r.page.total, r.page.title, r.page.archived], [500, total, '週末の雑談トピ', false])
  assert.deepEqual(r.warnings, [])
  assert.match(r.text.split('\n')[1], new RegExp(`^2<>匿名<><>2026/12/11\\(金\\) 20:55:02<>comment 2<><>\\d+<>${md5(2)}<>2<>1$`))

  r = await runThread(plugin, thread, ctx, { range: { from: 1100, to: 1150 } })
  assert.equal(r.page.posts[0].num, 1001)
  assert.ok(r.text.startsWith('%%IDX_OFFSET=1000%%'))

  r = await runThread(plugin, thread, ctx, { knownCount: 1000 })
  assert.deepEqual([r.page.posts[0].num, r.page.posts.at(-1)?.num], [1001, total], 'an update reads the page of the first new comment')
  r = await runThread(plugin, thread, ctx, { knownCount: 1000, retry: true })
  assert.equal(r.page.posts[0].num, 1, 'a retry starts over')
  assert.deepEqual(ctx.requests.map(q => q.url), [topicUrl(KEY), topicUrl(KEY, 3), topicUrl(KEY, 3), topicUrl(KEY)])

  // At a page boundary the next page does not exist yet: the site sends the reader to page 1.
  const even = createTestContext({ routes: { [topicUrl(KEY, 2)]: { text: topicPage(range(1, 500), 500), url: topicUrl(KEY) } } })
  r = await runThread(plugin, thread, even, { knownCount: 500 })
  assert.deepEqual([r.page.posts[0].num, r.page.total], [1, 500])

  const gone = createTestContext({ routes: { [topicUrl(KEY)]: { status: 404, text: 'お探しのページは見つかりませんでした。' } } })
  await assert.rejects(runThread(plugin, thread, gone), /not.found/i)
})

test('a comment goes as the built-in interpreter sent it; an image is sent first and named by the site', async () => {
  const done = '<html><body><h1>コメント投稿完了</h1></body></html>'
  const ctx = createTestContext({ domains, routes: { [`POST ${postUrl(KEY)}`]: done } })
  let r = await runReply(plugin, thread, ctx, { name: '', mail: 'id', message: '>>2\nわかる' }, domains)
  assert.deepEqual(r.result, { status: 'posted' })
  assert.equal(ctx.sends.length, 1)
  const fields = (i: number) => Object.fromEntries((ctx.sends[i].init.body as { name: string, value?: string }[]).map(p => [p.name, p.value ?? '<file>']))
  assert.deepEqual(fields(0), {
    is_post: '1', is_next: '1', is_spam: '0', is_error: '0', width: '', height: '', is_add_pic: '0', id_show_flag: '1',
    name: '', mailaddr: 'id', text: '>>2\nわかる',
  })
  assert.equal(ctx.sends[0].init.headers?.referer, postUrl(KEY))

  const png = { name: 'cat.png', type: 'image/png', data: Uint8Array.from([0x89, 0x50, 0x4e, 0x47]) }
  const confirm = `<form><input type="hidden" name="filename" value="2026/12/abc.png"><input type="hidden" name="width" value="640"></form>`
  let step = 0
  const withImage = createTestContext({ domains, routes: { [`POST ${postUrl(KEY)}`]: () => (step++ === 0 ? confirm : done) } })
  r = await runReply(plugin, thread, withImage, { message: '画像', files: [png] }, domains)
  assert.deepEqual(r.result, { status: 'posted' })
  const first = withImage.sends[0].init.body as any[]
  assert.deepEqual(first.map(p => p.name), ['text', 'name', 'anonymous', 'is_next', 'is_post', 'add_pic'])
  assert.deepEqual([...first[5].file.data], [...png.data])
  const second = Object.fromEntries((withImage.sends[1].init.body as any[]).map(p => [p.name, p.value]))
  assert.deepEqual([second.filename, second.is_add_pic, second.width, second.height, second.id_show_flag], ['2026/12/abc.png', '1', '640', '', '0'])

  const refused = createTestContext({ domains, routes: { [`POST ${postUrl(KEY)}`]: '<p class="subtext">画像の形式が<br>正しくありません</p>' } })
  r = await runReply(plugin, thread, refused, { message: 'x', files: [png] }, domains)
  assert.deepEqual(r.result, { status: 'error', message: '画像の形式が\n正しくありません' })
  assert.equal(refused.sends.length, 1, 'no comment without the image')

  assert.deepEqual(readAnswer({ status: 200, url: '', headers: {}, text: '<span style="color:red;">連続投稿です<br></span>' }), { status: 'error', message: '連続投稿です' })
  assert.deepEqual(readAnswer({ status: 200, url: '', headers: {}, text: '<meta property="og:url" content="https://girlschannel.net/">' }), { status: 'error', message: 'このトピックには書き込めません' })
  assert.equal(readAnswer({ status: 200, url: '', headers: {}, text: '<html>?</html>' }).status, 'error')
  assert.deepEqual(readAnswer({ status: 503, url: '', headers: {}, text: '' }), { status: 'error', message: '書き込めませんでした（HTTP 503）' })
})

test('votes and reports use the site\'s own requests; a report finds a comment\'s key when the log lacks it', async () => {
  const vote = `${O}/topics/post_value?value=1&topic_id=${KEY}&comment_id=vbox12`
  const ctx = createTestContext({
    domains,
    routes: {
      [vote]: 'true',
      [`${O}/topics/post_value?value=0&topic_id=${KEY}&comment_id=vbox12`]: 'false',
      [`${O}/topics/report_comment/${md5(12)}`]: '1',
      [`${O}/topics/report_comment/${md5(13)}`]: '0',
      [topicUrl(KEY)]: topicPage(range(1, 20), 20),
    },
  })
  assert.deepEqual(await runVote(plugin, { ...thread, res: 12 }, 'up', ctx, 4), { count: 5, warnings: [] })
  assert.equal(ctx.sends[0].init.method, 'GET')
  await assert.rejects(runVote(plugin, { ...thread, res: 12 }, 'down', ctx), /評価できませんでした/)
  await assert.rejects(runVote(plugin, thread, 'up', ctx), /コメント/)

  let r = await runAction(plugin, 'report', { ...thread, res: 12, postId: md5(12) }, ctx)
  assert.deepEqual(r, { message: '通報ありがとうございます。通報回数が一定数を超えたコメントは自動的に削除されます。', reload: false, warnings: [] })
  assert.equal(ctx.requests.length, 0)
  r = await runAction(plugin, 'report', { ...thread, res: 13 }, ctx)
  assert.equal(r.message, 'あなたはこのコメントをすでに通報済みです。')
  assert.deepEqual(ctx.requests.map(q => q.url), [topicUrl(KEY)], 'the key from the comment\'s page')
  await assert.rejects(runAction(plugin, 'report', { ...thread, res: 1 }, ctx), /通報できません/, 'the topic itself has no key')
  await assert.rejects(runAction(plugin, 'report', { ...thread, res: 2, postId: '../x' }, ctx), /HTTP 404/)
  await assert.rejects(runAction(plugin, 'delete', { ...thread, res: 2 }, ctx), /unknown action/)
})
