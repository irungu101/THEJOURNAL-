import type { ArticleBlock } from './articleTypes'

export function createArticleBlockId() {
  return globalThis.crypto?.randomUUID?.()
    ?? `article-block-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function withArticleBlockIds(blocks: ArticleBlock[]): ArticleBlock[] {
  return blocks.map((block) =>
    block.id ? block : { ...block, id: createArticleBlockId() },
  )
}
