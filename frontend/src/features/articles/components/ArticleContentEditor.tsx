import { ArrowDown, ArrowUp, Image, Plus, Trash2 } from 'lucide-react'
import type { ArticleBlock } from '../articleTypes'
import { createArticleBlockId } from '../articleContentUtils'

interface ArticleContentEditorProps {
  blocks: ArticleBlock[]
  onChange: (blocks: ArticleBlock[]) => void
}

function ArticleContentEditor({
  blocks,
  onChange,
}: ArticleContentEditorProps) {
  function updateBlock(index: number, block: ArticleBlock) {
    onChange(blocks.map((current, position) => position === index ? block : current))
  }

  function addBlock(type: 'paragraph' | 'heading' | 'quote' | 'list') {
    const id = createArticleBlockId()
    const block: ArticleBlock = type === 'list'
      ? { id, type, items: [] }
      : type === 'quote'
        ? { id, type, text: '', attribution: '' }
        : { id, type, text: '' }
    onChange([...blocks, block])
  }

  function moveBlock(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= blocks.length) return
    const next = [...blocks]
    ;[next[index], next[target]] = [next[target], next[index]]
    onChange(next)
  }

  function removeBlock(index: number) {
    onChange(blocks.filter((_block, position) => position !== index))
  }

  return (
    <div className="studio-content-editor">
      {blocks.length === 0 && (
        <p className="studio-editor-empty">
          Begin with a paragraph or add a heading. Article content is saved as
          the same structured blocks used by the public article page.
        </p>
      )}

      {blocks.map((block, index) => (
        <fieldset className="studio-content-block" key={block.id ?? index}>
          <legend>
            {block.type === 'image' ? 'Existing image' : `${block.type} ${index + 1}`}
          </legend>
          <div className="studio-content-block-tools">
            <button
              aria-label={`Move block ${index + 1} up`}
              disabled={index === 0}
              onClick={() => moveBlock(index, -1)}
              type="button"
            >
              <ArrowUp aria-hidden="true" size={15} />
            </button>
            <button
              aria-label={`Move block ${index + 1} down`}
              disabled={index === blocks.length - 1}
              onClick={() => moveBlock(index, 1)}
              type="button"
            >
              <ArrowDown aria-hidden="true" size={15} />
            </button>
            <button
              aria-label={`Remove block ${index + 1}`}
              onClick={() => removeBlock(index)}
              type="button"
            >
              <Trash2 aria-hidden="true" size={15} />
            </button>
          </div>

          {block.type === 'paragraph' && (
            <label>
              <span className="sr-only">Paragraph {index + 1}</span>
              <textarea
                onChange={(event) =>
                  updateBlock(index, { ...block, text: event.target.value })
                }
                rows={5}
                value={block.text}
              />
            </label>
          )}

          {block.type === 'heading' && (
            <label>
              <span className="sr-only">Heading {index + 1}</span>
              <input
                onChange={(event) =>
                  updateBlock(index, { ...block, text: event.target.value })
                }
                value={block.text}
              />
            </label>
          )}

          {block.type === 'quote' && (
            <div className="studio-content-block-fields">
              <label>
                <span>Quotation</span>
                <textarea
                  onChange={(event) =>
                    updateBlock(index, { ...block, text: event.target.value })
                  }
                  rows={3}
                  value={block.text}
                />
              </label>
              <label>
                <span>Attribution</span>
                <input
                  onChange={(event) =>
                    updateBlock(index, { ...block, attribution: event.target.value })
                  }
                  value={block.attribution ?? ''}
                />
              </label>
            </div>
          )}

          {block.type === 'list' && (
            <div className="studio-content-block-fields">
              <label>
                <span>List items, one per line</span>
                <textarea
                  onChange={(event) =>
                    updateBlock(index, {
                      ...block,
                      items: event.target.value.split('\n'),
                    })
                  }
                  rows={4}
                  value={block.items.join('\n')}
                />
              </label>
              <label className="studio-inline-checkbox">
                <input
                  checked={Boolean(block.ordered)}
                  onChange={(event) =>
                    updateBlock(index, { ...block, ordered: event.target.checked })
                  }
                  type="checkbox"
                />
                Numbered list
              </label>
            </div>
          )}

          {block.type === 'image' && (
            <div className="studio-existing-image">
              <Image aria-hidden="true" size={18} />
              <span>
                {block.caption || block.photo.alt || 'Inline image'}
                <small>
                  Existing image data is preserved unless you remove this block.
                </small>
              </span>
            </div>
          )}
        </fieldset>
      ))}

      <div
        aria-label="Add content block"
        className="studio-add-content-actions"
        role="group"
      >
        <button onClick={() => addBlock('paragraph')} type="button">
          <Plus aria-hidden="true" size={15} /> Paragraph
        </button>
        <button onClick={() => addBlock('heading')} type="button">
          <Plus aria-hidden="true" size={15} /> Heading
        </button>
        <button onClick={() => addBlock('quote')} type="button">
          <Plus aria-hidden="true" size={15} /> Quote
        </button>
        <button onClick={() => addBlock('list')} type="button">
          <Plus aria-hidden="true" size={15} /> List
        </button>
      </div>
    </div>
  )
}

export default ArticleContentEditor
