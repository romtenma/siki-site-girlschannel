// Siki site plugin for ガールズちゃんねる (girlschannel.net).
//
//   https://girlschannel.net/rank/                       → board topics (today's popular topics)
//   https://girlschannel.net/topics/category/<c>/        → board <c> (a category's new topics)
//   https://girlschannel.net/topics/[amp/]<id>/[<p>/]    → thread <id>
//   https://girlschannel.net/comment/<id>/<n>/           → thread <id>, comment n
//
// Board and thread keys are the built-in interpreter's, so logs it stored still open.
// A thread's board is the category whose list showed it, else the category its first
// comment's page names, else topics. (The built-in interpreter read the topic page, whose
// breadcrumbs now name 実況 (realtime) for every topic; Siki keeps the boards it chose
// in its t2b.json, so its logs still open.)
//
// Comments are numbered as on the site, from 1, 500 to a page (/topics/<id>/<p>/), so
// long topics are read in parts (siki.thread.partial). A comment's report key (md5) is its
// postId. Topics with no comment form (about two months old) are past logs.
//
// Writing is anonymous and needs no sign-in: a comment, with an image sent first for the
// site to keep, as the built-in interpreter did; plus / minus votes; and reports.

import type {
  ActionResult, BoardInfo, BoardRef, FetchResult, Post, PostContext, PostDraft, PostResult, SiteContext, SitePlugin,
  SiteRef, ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow, VoteKind, VoteResult,
} from '@romtenma/siki-site-plugin-sdk'

export const HOST = 'girlschannel.net'
const ORIGIN = `https://${HOST}`
/** The ranking's board key (the built-in interpreter's). */
export const RANK = 'topics'
/** Comments on a topic page. */
export const PAGE_SIZE = 500
const NONAME = '匿名'
/** Thread → board entries kept in the store. */
const BOARDS_KEPT = 3000
/** Category pages read for a category's list, as the built-in interpreter did. */
const CATEGORY_PAGES = 2

export const CATEGORIES: Record<string, string> = {
  love: '恋愛・結婚',
  cosme: '美容・コスメ',
  fashion: 'ファッション',
  hair: '髪型',
  otona: '大人',
  gossip: '芸能人',
  cook: '料理・食べ物',
  diet: 'ダイエット',
  family: '家族・子育て',
  health: '医療・健康',
  life: '生活',
  work: '仕事',
  realtime: '実況',
  tv: 'テレビ・CM',
  movie: 'ドラマ・映画',
  comic: 'マンガ・アニメ・本',
  music: '音楽',
  images: '画像',
  news: 'ニュース',
  politics: '政治・経済',
  sports: 'スポーツ',
  tech: 'IT・インターネット',
  animal: '犬・猫・動物',
  talk: '質問・雑談',
  topics: '人気トピック',
}

const KEY_RE = /^\d{1,12}$/
const BOARD_RE = /^\w{1,40}$/
const MD5_RE = /^[0-9a-f]{32}$/

const threadOk = (ref: ThreadRef) => ref.host === HOST && BOARD_RE.test(ref.board) && KEY_RE.test(ref.threadkey)

/** The topic page holding comment num. */
export const pageOf = (num: number) => Math.floor((Math.max(1, num) - 1) / PAGE_SIZE) + 1

export const topicUrl = (key: string, page = 1) => `${ORIGIN}/topics/${key}/${page > 1 ? `${page}/` : ''}`
export const commentUrl = (key: string, num: number) => `${ORIGIN}/comment/${key}/${num}/`
export const postUrl = (key: string) => `${ORIGIN}/make_comment/${key}/`
export const boardUrl = (board: string) => board === RANK ? `${ORIGIN}/rank/` : `${ORIGIN}/topics/category/${board}`

const decodeEntities = (s: string) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&')

/** Plain text of an HTML fragment, on one line. Full-width spaces stay, as on the site. */
export const plainText = (html: string) => decodeEntities(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')).replace(/[ \t\r\n\f\v]+/g, ' ').replace(/^ | $/g, '')

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** "2026/12/11(金) 20:55:39" (or without seconds, or without the space) in Japan time. */
export function siteTime(text: string): number | undefined {
  const m = text.match(/(\d{4})\/(\d{2})\/(\d{2})(?:\([^)]*\))?\s*(\d{2}):(\d{2})(?::(\d{2}))?/)
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5], +(m[6] ?? 0)) : undefined
}

const AGO: Record<string, number> = { 秒: 1000, 分: 60000, 時間: 3600000, 日: 86400000, ヶ月: 2592000000 }

/**
 * The element starting at `start` (an opening tag) up to its matching closing tag, for
 * elements that nest (div, li). Returns the end index after the closing tag.
 */
export function elementEnd(html: string, start: number, tag: string): number {
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi')
  re.lastIndex = start
  let depth = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1
    if (depth === 0) return re.lastIndex
  }
  return html.length
}

/** The inside of the first element of `tag` whose opening tag matches `open`. */
function innerOf(html: string, open: RegExp, tag: string): string | undefined {
  const m = open.exec(html)
  if (!m) return
  const end = elementEnd(html, m.index, tag)
  return html.slice(m.index + m[0].length, end).replace(new RegExp(`</${tag}>$`, 'i'), '')
}

/** A topic list (the ranking or a category page): rows with the comment count and the latest comment's time. */
export function parseTopicList(html: string, now = Date.now()): ThreadRow[] {
  const rows: ThreadRow[] = []
  const seen = new Set<string>()
  const list = innerOf(html, /<ul class="topic-list"[^>]*>/, 'ul') ?? ''
  for (const chunk of list.split(/<li\b[^>]*>/).slice(1)) {
    const key = chunk.match(/<a href="\/topics\/(\d{1,12})\/"/)?.[1]
    if (!key || seen.has(key)) continue
    const title = plainText(chunk.match(/<p class="title">([\s\S]*?)<\/p>/)?.[1] ?? '')
    const comment = plainText(chunk.match(/<p class="comment[^"]*">([\s\S]*?)<\/p>/)?.[1] ?? '').replace(/\s+/g, '')
    const count = comment.match(/^(\d+)コメント/)
    if (!title || !count) continue
    seen.add(key)
    const row: ThreadRow = { threadkey: key, title, resCount: Number(count[1]) }
    const ago = comment.match(/コメント(\d+)(秒|分|時間|日|ヶ月)前/)
    const updated = ago ? now - Number(ago[1]) * AGO[ago[2]] : siteTime(comment)
    if (updated !== undefined) row.updatedAt = updated
    const thumb = chunk.match(/<img\b[^>]*\sdata-src="(https?:\/\/[^"]+)"/)?.[1]
    if (thumb) row.thumbnail = decodeEntities(thumb)
    rows.push(row)
  }
  return rows
}

/** A comment's body as Siki's HTML: text, line breaks, anchors, the image and a quoted link. */
export function commentBody(inner: string): string {
  let html = inner.replace(/<!--[\s\S]*?-->/g, '')
  // Blocks the site draws: the image (its full size) and a quoted article (as [title](url)).
  // They become HTML text, decoded below with the rest.
  html = replaceBlocks(html, 'comment-img', block => {
    const src = block.match(/<img\b[^>]*\sdata-src="([^"]+)"/)?.[1] ?? block.match(/<img\b[^>]*\ssrc="([^"]+)"/)?.[1]
    return src ? `<br>${src}` : ''
  })
  html = replaceBlocks(html, 'comment-url', block => {
    const a = block.match(/<a\b[^>]*\shref="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
    return a ? `<br>[${escapeHtml(plainText(a[2]))}](${a[1]})` : ''
  })
  // Text nodes are trimmed as the built-in interpreter did: the page's indentation goes.
  const parts: string[] = []
  for (const piece of html.split(/(<br\s*\/?>|<span class="res-anchor">[\s\S]*?<\/span>)/i)) {
    if (/^<br/i.test(piece)) parts.push('\n')
    else if (/^<span class="res-anchor">/.test(piece)) parts.push(`${plainText(piece)} `)
    else parts.push(decodeEntities(piece.replace(/<[^>]*>/g, '')).trim())
  }
  return parts.join('')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/^\s+|\s+$/g, '')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '<br>')
}

/** Replaces each <div class="name"> block, nested divs and all. */
function replaceBlocks(html: string, name: string, to: (block: string) => string): string {
  const open = new RegExp(`<div class="${name}"[^>]*>`, 'g')
  let out = ''
  let at = 0
  for (let m = open.exec(html); m; m = open.exec(html)) {
    if (m.index < at) continue
    const end = elementEnd(html, m.index, 'div')
    out += html.slice(at, m.index) + to(html.slice(m.index, end))
    at = end
    open.lastIndex = end
  }
  return out + html.slice(at)
}

export type TopicPage = {
  title?: string
  /** The topic's comment count, which is its last comment's number. */
  total: number
  /** No comment form: the topic no longer takes comments. */
  archived: boolean
  posts: Post[]
}

/** A topic page: its comments, with a deleted comment for each number the page skips. */
export function parseTopicPage(html: string, page: number): TopicPage {
  const head = innerOf(html, /<div class="head-area"[^>]*>/, 'div') ?? ''
  const title = plainText(head.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? '') || undefined
  const total = Number(head.match(/<span>(\d+)コメント<\/span>/)?.[1] ?? 0)
  const result: TopicPage = { title, total, archived: !/<form id="form"/.test(html), posts: [] }
  const list = innerOf(html, /<ul class="topic-comment"[^>]*>/, 'ul') ?? ''
  const byNum = new Map<number, Post>()
  const open = /<li class="comment-item" id="comment(\d+)"[^>]*>/g
  for (let m = open.exec(list); m; m = open.exec(list)) {
    const end = elementEnd(list, m.index, 'li')
    const post = parseComment(list.slice(m.index + m[0].length, end))
    open.lastIndex = end
    if (post && !byNum.has(post.num)) byNum.set(post.num, post)
  }
  const nums = [...byNum.keys()]
  if (!nums.length) return result
  result.total = Math.max(result.total, ...nums)
  // Deleted comments leave gaps: fill the page from its first number to its last (or the total).
  const first = (page - 1) * PAGE_SIZE + 1
  const last = Math.min(page * PAGE_SIZE, result.total)
  for (let n = first; n <= last; n++) result.posts.push(byNum.get(n) ?? { num: n, name: '', body: '', deleted: true })
  return result
}

/** One comment (the inside of its li). */
export function parseComment(html: string): Post | undefined {
  const info = plainText(html.match(/<p class="info">([\s\S]*?)<\/p>/)?.[1] ?? '').replace(/\s*\[通報\]\s*/, ' ').trim()
  const m = info.match(/^(\d+)\.\s+(.*?)\s*(\d{4}\/\d{2}\/\d{2}\([^)]*\)\s*\d{2}:\d{2}:\d{2})(?:\s*ID:\s*(\S+))?/)
  if (!m) return
  const post: Post = { num: Number(m[1]), name: escapeHtml(m[2] || NONAME), body: '' }
  post.dateText = m[3]
  const postedAt = siteTime(m[3])
  if (postedAt !== undefined) post.postedAt = postedAt
  if (m[4]) post.id = m[4]
  const md5 = html.match(/<span\b[^>]*\smd5="([0-9a-f]{32})"/)?.[1]
  if (md5) post.postId = md5
  post.body = commentBody(innerOf(html, /<div class="body\b[^"]*">/, 'div') ?? '')
  const up = html.match(/icon-rate-wrap-plus">\s*<div class="counter">\s*<p>\+?(\d+)<\/p>/)?.[1]
  const down = html.match(/icon-rate-wrap-minus">\s*<div class="counter">\s*<p>-?(\d+)<\/p>/)?.[1]
  if (up !== undefined || down !== undefined) post.votes = { up: Number(up ?? 0), down: Number(down ?? 0) }
  return post
}

const fail = (ctx: SiteContext, res: FetchResult) => res.status === 404 || res.status === 410
  ? ctx.errors.notFound()
  : new Error(`HTTP ${res.status}`)

/**
 * A topic page. A page past the last one sends the reader to the topic's first page; the
 * result is then page 1.
 */
async function readTopic(ctx: SiteContext, key: string, page: number): Promise<TopicPage & { page: number }> {
  const res = await ctx.fetch(topicUrl(key, page))
  if (res.status !== 200) throw fail(ctx, res)
  const at = page > 1 && res.url.replace(/[?#].*$/, '') === topicUrl(key) ? 1 : page
  const data = parseTopicPage(res.text, at)
  if (!data.posts.length && !data.total) throw ctx.errors.notFound('no comments')
  return { ...data, page: at }
}

type StoredBoards = Record<string, string>

/** The board a thread was listed in, or found on, from the store. */
async function storedBoard(ctx: SiteContext, key: string): Promise<string | undefined> {
  const board = (await ctx.store.get<StoredBoards>('boards'))?.[key]
  return board && BOARD_RE.test(board) ? board : undefined
}

/** Remembers boards of threads, newest last, keeping BOARDS_KEPT. */
async function saveBoards(ctx: SiteContext, board: string, keys: string[]) {
  const boards = (await ctx.store.get<StoredBoards>('boards')) ?? {}
  if (keys.every(k => boards[k] === board)) return
  for (const k of keys) {
    delete boards[k]
    boards[k] = board
  }
  const all = Object.keys(boards)
  for (const old of all.slice(0, Math.max(0, all.length - BOARDS_KEPT))) delete boards[old]
  await ctx.store.set('boards', boards)
}

/**
 * A topic's board when no list showed it: the category in the breadcrumbs of its first
 * comment's page, which is lighter than the topic page and names the real category.
 */
async function lookUpBoard(ctx: SiteContext, key: string): Promise<string> {
  try {
    const res = await ctx.fetch(commentUrl(key, 1))
    const category = res.status === 200 ? res.text.match(/class="breadcrumb"><a href="\/topics\/category\/(\w{1,40})\/?"/)?.[1] : undefined
    if (category) {
      await saveBoards(ctx, category, [key])
      return category
    }
  } catch (e) {
    ctx.log.warn(`board of ${key}: ${e instanceof Error ? e.message : e}`)
  }
  return RANK
}

const plugin: SitePlugin = {
  async resolveUrl(url: URL, ctx: SiteContext): Promise<SiteRef | null> {
    if (url.hostname !== HOST) return null
    const p = url.pathname
    const category = p.match(/^\/topics\/category\/(\w{1,40})(?:\/(?:\d+\/?)?)?$/)?.[1]
    if (category) return { type: 'board', host: HOST, board: category }
    if (/^\/(?:(?:rank|new)(?:\/\d+)?\/?|topics\/?)?$/.test(p)) return { type: 'board', host: HOST, board: RANK }
    let key: string | undefined
    let res: number | undefined
    const topic = p.match(/^\/topics\/(?:amp\/)?(\d{1,12})(?:\/(\d{1,3}))?\/?$/)
    const comment = p.match(/^\/comment\/(\d{1,12})\/(\d{1,7})\/?$/)
    if (topic) {
      key = topic[1]
      const hash = url.hash.match(/^#comment(\d{1,7})$/)?.[1]
      if (hash) res = Number(hash)
      else if (topic[2] && Number(topic[2]) > 1) res = (Number(topic[2]) - 1) * PAGE_SIZE + 1
    } else if (comment) {
      key = comment[1]
      res = Number(comment[2])
    }
    if (!key) return null
    const board = (await storedBoard(ctx, key)) ?? (await lookUpBoard(ctx, key))
    return { type: 'thread', host: HOST, board, threadkey: key, ...(res ? { res } : {}) }
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return boardUrl(ref.board)
    // The built-in interpreter's forms, so stored and synced URLs keep their shape.
    return ref.res ? commentUrl(ref.threadkey, ref.res) : topicUrl(ref.threadkey)
  },

  async getBoardInfo(ref: BoardRef): Promise<BoardInfo> {
    return { title: CATEGORIES[ref.board] ?? ref.board, noname: NONAME }
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    if (ref.host !== HOST || !BOARD_RE.test(ref.board)) throw ctx.errors.notFound(`no board ${ref.board}`)
    const pages = ref.board === RANK ? 1 : CATEGORY_PAGES
    const rows: ThreadRow[] = []
    for (let page = 1; page <= pages; page++) {
      const url = `${boardUrl(ref.board)}${ref.board === RANK ? '' : '/'}${page > 1 ? `${page}/` : ''}`
      const res = await ctx.fetch(url)
      if (res.status !== 200) {
        if (page > 1) break
        throw fail(ctx, res)
      }
      const known = new Set(rows.map(r => r.threadkey))
      rows.push(...parseTopicList(res.text).filter(r => !known.has(r.threadkey)))
    }
    // Topics opened from a category's list belong to it (the ranking spans categories).
    if (ref.board !== RANK && rows.length) await saveBoards(ctx, ref.board, rows.map(r => r.threadkey))
    return rows
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    if (!threadOk(ref)) throw ctx.errors.notFound()
    // The reader scrolled to comments not loaded; otherwise the page of the first new
    // comment (the first page when opening or retrying). Later pages load as the reader
    // scrolls to them.
    const from = opts.range ? opts.range.from : (opts.retry ? 0 : opts.knownCount) + 1
    const data = await readTopic(ctx, ref.threadkey, pageOf(from))
    const page: ThreadPage = { posts: data.posts, total: data.total, archived: data.archived }
    if (data.title) page.title = data.title
    return page
  },

  post: {
    async reply(ref: ThreadRef, draft: PostDraft, ctx: PostContext): Promise<PostResult> {
      if (!threadOk(ref)) return { status: 'error', message: 'トピックの URL が正しくありません' }
      const url = postUrl(ref.threadkey)
      const headers = { referer: url, origin: ORIGIN }
      // The image goes first; the site keeps it and names it in the confirmation page.
      let picture: Record<string, string> = {}
      const file = draft.files?.[0]
      if (file) {
        const sent = await ctx.send(url, {
          method: 'POST', headers,
          body: [
            { name: 'text', value: draft.message },
            { name: 'name', value: draft.name },
            { name: 'anonymous', value: '匿名で投稿' },
            { name: 'is_next', value: '0' },
            { name: 'is_post', value: '1' },
            { name: 'add_pic', file },
          ],
        })
        const filename = hiddenValue(sent.text, 'filename')
        if (!filename) {
          const answer = readAnswer(sent)
          return { status: 'error', message: answer.status === 'error' && !answer.unknown ? answer.message : '画像を送れませんでした' }
        }
        picture = { filename, is_add_pic: '1', width: hiddenValue(sent.text, 'width') ?? '', height: hiddenValue(sent.text, 'height') ?? '' }
      }
      // The fields the built-in interpreter sent.
      const fields: Record<string, string> = {
        is_post: '1', is_next: '1', is_spam: '0', is_error: '0', width: '', height: '', is_add_pic: '0',
        id_show_flag: draft.mail ? '1' : '0',
        ...picture,
        name: draft.name,
        mailaddr: draft.mail,
        text: draft.message,
      }
      const res = await ctx.send(url, { method: 'POST', headers, body: Object.entries(fields).map(([name, value]) => ({ name, value })) })
      const answer = readAnswer(res)
      if (answer.status === 'posted') return { status: 'posted' }
      if (answer.unknown) ctx.log.info(`post answer: HTTP ${res.status} at ${res.url}: ${plainText(res.text.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? '').slice(0, 100)}`)
      return { status: 'error', message: answer.message }
    },

    async vote(ref: ThreadRef, kind: VoteKind, ctx: PostContext): Promise<VoteResult> {
      if (!threadOk(ref) || !ref.res) throw new Error('評価するコメントが分かりません')
      const q = new URLSearchParams({ value: kind === 'up' ? '1' : '0', topic_id: ref.threadkey, comment_id: `vbox${ref.res}` })
      const res = await ctx.send(`${ORIGIN}/topics/post_value?${q}`, {
        method: 'GET',
        headers: { accept: 'application/json, text/plain, */*', referer: topicUrl(ref.threadkey, pageOf(ref.res)) },
      })
      if (res.status === 200 && res.text.trim() === 'true') return {}
      throw new Error(`評価できませんでした（HTTP ${res.status} ${plainText(res.text).slice(0, 60)}）`)
    },

    async runAction(action: string, ref: ThreadRef, ctx: PostContext): Promise<ActionResult> {
      if (action !== 'report') throw new Error(`unknown action ${action}`)
      if (!threadOk(ref)) throw new Error('トピックの URL が正しくありません')
      let md5 = ref.postId && MD5_RE.test(ref.postId) ? ref.postId : undefined
      if (!md5 && ref.res) {
        // A comment stored without its key (by the built-in interpreter): read its page.
        const data = await readTopic(ctx, ref.threadkey, pageOf(ref.res))
        md5 = data.posts.find(p => p.num === ref.res)?.postId
      }
      if (!md5) throw new Error('このコメントは通報できません')
      const res = await ctx.send(`${ORIGIN}/topics/report_comment/${md5}`, {
        method: 'GET',
        headers: { accept: 'application/json, text/plain, */*', referer: ref.res ? topicUrl(ref.threadkey, pageOf(ref.res)) : topicUrl(ref.threadkey) },
      })
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`)
      // The site's own words (topic.js): 1 is a new report.
      return {
        message: res.text.trim() === '1'
          ? '通報ありがとうございます。通報回数が一定数を超えたコメントは自動的に削除されます。'
          : 'あなたはこのコメントをすでに通報済みです。',
      }
    },
  },
}

export default plugin

function hiddenValue(html: string, name: string): string | undefined {
  for (const input of html.matchAll(/<input\b([^>]*)>/g)) {
    if (input[1].match(/\sname="([^"]*)"/)?.[1] !== name) continue
    const value = input[1].match(/\svalue="([^"]*)"/)?.[1]
    return value === undefined ? undefined : decodeEntities(value)
  }
}

export type Answer = { status: 'posted', unknown?: false } | { status: 'error', message: string, unknown?: boolean }

/** What the site's answer to a comment means, read as the built-in interpreter did. */
export function readAnswer(res: FetchResult): Answer {
  const body = res.text
  if (res.status >= 400) return { status: 'error', message: `書き込めませんでした（HTTP ${res.status}）` }
  if (/<h1>コメント投稿完了<\/h1>/.test(body)) return { status: 'posted' }
  const red = body.match(/<span style="color:red;">([\s\S]*?)<br/)?.[1]
  if (red && plainText(red)) return { status: 'error', message: plainText(red) }
  const sub = body.match(/<p class="subtext"[^>]*>([\s\S]*?)<\/p>/)?.[1]
  if (sub && plainText(sub)) return { status: 'error', message: sub.split(/<br\s*\/?>/i).map(plainText).filter(Boolean).join('\n') }
  if (!body.trim() || /<meta property="og:url" content="https:\/\/girlschannel\.net\/">/.test(body)) {
    return { status: 'error', message: 'このトピックには書き込めません' }
  }
  return { status: 'error', message: '書き込めたか確かめられませんでした。トピックを読み直してください', unknown: true }
}
