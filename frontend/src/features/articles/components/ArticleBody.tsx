import type { ArticleBlock } from '../articleTypes'
import type { EditorialPhoto as EditorialPhotoType } from '../../../types/article'
import EditorialPhoto from '../../../components/common/EditorialPhoto'
import { editorialPhotos } from '../photos'

interface ArticleBodyProps {
  content: ArticleBlock[]
}

function ArticleBody({ content }: ArticleBodyProps) {
  return (
    <div className="article-prose">
      {content.map((block, index) => {
        switch (block.type) {
          case 'paragraph':
            return <p key={index}>{block.text}</p>
          case 'heading':
            return (
              <h2 id={block.id || `section-${index}`} key={index}>
                {block.text}
              </h2>
            )
          case 'quote':
            return (
              <blockquote key={index}>
                <p>{block.text}</p>
                {block.attribution && <cite>{block.attribution}</cite>}
              </blockquote>
            )
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul'
            return (
              <List key={index}>
                {block.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </List>
            )
          }
          case 'image':
            const photo: EditorialPhotoType = {
              ...block.photo,
              fallback: block.photo.fallback ?? editorialPhotos.hero,
            }
            return (
              <EditorialPhoto
                caption={block.caption}
                className="article-inline-photo"
                key={index}
                loading="lazy"
                photo={photo}
                sizes="(min-width: 760px) 680px, calc(100vw - 40px)"
              />
            )
        }
      })}
    </div>
  )
}

export default ArticleBody
