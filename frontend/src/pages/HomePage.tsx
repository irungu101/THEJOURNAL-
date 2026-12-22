import { ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import Container from '../components/common/Container'
import FeaturedArticle from '../components/common/FeaturedArticle'
import { useArticles } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { usePageMeta } from '../hooks/usePageMeta'

function HomePage() {
  usePageMeta(
    'The Journal — A space for the in-between',
    'Thoughtful writing and good conversation, gathered in one place.',
  )
  const articlesQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const articleCards = (articlesQuery.data?.results ?? []).map(toArticleCardData)
  const featuredStory =
    articleCards.find((article) => article.featured) ?? articleCards[0] ?? null
  const latestArticles = featuredStory
    ? articleCards.filter((article) => article.slug !== featuredStory.slug).slice(0, 3)
    : []

  return (
    <>
      <section className="home-hero">
        <Container>
          <div className="home-hero-copy">
            <span className="eyebrow">Independent writing on public life</span>
            <h1>
              Writing on power, culture and <em>the lives we share.</em>
            </h1>
            <p className="hero-description">
              Thoughtful essays on power, culture, gender and the questions
              shaping our common life.
            </p>
            <div className="hero-buttons">
              <Link className="button button-primary" to="/articles">
                Explore the writing <ArrowRight size={15} aria-hidden="true" />
              </Link>
              <Link className="button button-outline" to="/community">
                Join the community
              </Link>
            </div>
          </div>
        </Container>
      </section>

      <section className="featured-section" aria-labelledby="featured-heading">
        <Container>
          <div className="section-heading">
            <div>
              <span className="eyebrow">Featured perspective</span>
              <h2 id="featured-heading">The lead essay</h2>
            </div>
            <Link className="text-link" to="/articles">
              All articles <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          {articlesQuery.isPending ? (
            <p className="home-articles-state" role="status">
              Loading the latest writing…
            </p>
          ) : articlesQuery.isError ? (
            <div className="home-articles-state" role="alert">
              <p>The writing could not be loaded right now.</p>
              <button
                className="button button-outline"
                disabled={articlesQuery.isFetching}
                onClick={() => void articlesQuery.refetch()}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : featuredStory ? (
            <FeaturedArticle article={featuredStory} />
          ) : (
            <p className="home-articles-state">
              No stories have been published yet. Please check back soon.
            </p>
          )}
        </Container>
      </section>

      {latestArticles.length > 0 && (
        <section className="latest-section" aria-labelledby="latest-heading">
          <Container>
            <div className="section-heading">
              <div>
                <span className="eyebrow">Fresh from the journal</span>
                <h2 id="latest-heading">Latest writing</h2>
              </div>
              <Link className="text-link" to="/articles">
                View all articles <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="article-grid article-grid-home">
              {latestArticles.map((article) => (
                <ArticleCard article={article} key={article.slug} />
              ))}
            </div>
          </Container>
        </section>
      )}

      <section className="membership-section">
        <Container className="membership-panel">
          <div className="membership-copy">
            <span className="eyebrow">A closer read</span>
            <h2>Support the work. Read every story.</h2>
            <p>
              One membership pass unlocks every paid article and supports
              independent writing.
            </p>
          </div>
          <Link className="button button-light" to="/membership">
            View membership options <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </Container>
      </section>
    </>
  )
}

export default HomePage
