import { ArrowRight, ArrowUpRight, MessageCircle, MessagesSquare, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import ArticleCard from '../components/common/ArticleCard'
import EditorialPhoto from '../components/common/EditorialPhoto'
import FeaturedArticle from '../components/common/FeaturedArticle'
import NewsletterForm from '../components/common/NewsletterForm'
import PublicPromotionCard from '../components/common/PublicPromotionCard'
import { editorialPhotos } from '../features/articles/photos'
import { useArticles } from '../features/articles/articleQueries'
import { toArticleCardData } from '../features/articles/articleUtils'
import { usePublicPromotions } from '../features/promotions/promotionQueries'
import './HomePagePromotions.css'

function HomePage() {
  const articlesQuery = useArticles({ pageSize: 12, ordering: '-published_at' })
  const articleCards = (articlesQuery.data?.results ?? []).map(toArticleCardData)
  const featuredStory =
    articleCards.find((article) => article.featured) ?? articleCards[0] ?? null
  const latestArticles = featuredStory
    ? articleCards.filter((article) => article.slug !== featuredStory.slug)
    : []
  const featuredPromotionsQuery = usePublicPromotions('HOME_FEATURED')
  const homepagePromotionsQuery = usePublicPromotions('HOME_CARDS')
  const featuredPromotion = featuredPromotionsQuery.data?.results[0]
  const homepagePromotions = homepagePromotionsQuery.data?.results.slice(0, 2) ?? []

  return (
    <>
      <section className="hero-section">
        <div className="hero-copy">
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
          <p className="hero-note">Independent perspective. Open conversation.</p>
        </div>
        <div className="hero-visual">
          <EditorialPhoto
            caption="An urban portrait"
            className="hero-image-frame"
            fetchPriority="high"
            loading="eager"
            photo={editorialPhotos.hero}
            sizes="(min-width: 1200px) 550px, (min-width: 801px) 45vw, 100vw"
          />
          <span className="hero-stamp" aria-hidden="true">
            Read<br />slowly
          </span>
        </div>
      </section>

      <section className="featured-section" aria-labelledby="featured-heading">
        <div className="section-wrap">
          <div className="section-heading">
            <div>
              <span className="eyebrow">Featured perspective</span>
              <h2 id="featured-heading">The lead essay</h2>
            </div>
            <Link className="text-link" to="/articles">
              All articles <ArrowUpRight size={15} aria-hidden="true" />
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
        </div>
      </section>

      {latestArticles.length > 0 && (
        <section className="latest-section" aria-labelledby="latest-heading">
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <span className="eyebrow">Fresh from the journal</span>
                <h2 id="latest-heading">Latest writing</h2>
              </div>
              <Link className="text-link" to="/articles">
                View all articles <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="article-grid article-grid-editorial">
              {latestArticles.map((article, index) => (
                <ArticleCard
                  article={article}
                  featured={index === 0}
                  key={article.slug}
                />
              ))}
            </div>
          </div>
        </section>
      )}

      {(featuredPromotion ||
        homepagePromotions.length > 0 ||
        featuredPromotionsQuery.isError ||
        homepagePromotionsQuery.isError) && (
        <section
          aria-labelledby="home-promotions-heading"
          className="home-promotions-section"
        >
          <div className="section-wrap">
            <div className="section-heading">
              <div>
                <span className="eyebrow">From the creator</span>
                <h2 id="home-promotions-heading">A few things worth sharing</h2>
                <p>Books, events and other creator-owned offerings.</p>
              </div>
              <Link className="text-link" to="/offers">
                All offers <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            {(featuredPromotionsQuery.isError || homepagePromotionsQuery.isError) && (
              <p className="home-promotions-error" role="status">
                Some creator offers are temporarily unavailable.
              </p>
            )}
            {featuredPromotion && (
              <PublicPromotionCard featured promotion={featuredPromotion} />
            )}
            {homepagePromotions.length > 0 && (
              <div className="home-promotion-grid">
                {homepagePromotions.map((promotion) => (
                  <PublicPromotionCard key={promotion.id} promotion={promotion} />
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section className="about-section" id="about">
        <div className="section-wrap about-section-inner">
          <div className="about-copy">
            <span className="eyebrow">A note from the creator</span>
            <h2>A space for the things we don’t always say out loud.</h2>
            <p>
              This journal is taking shape as a home for independent opinion,
              cultural criticism, and essays about the forces shaping public
              and private life. It’s a place to question easy answers and make
              room for conversation.
            </p>
            <Link className="text-link" to="/about">
              A little more about this space{' '}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <section className="community-section">
        <div className="section-wrap community-panel">
          <div className="community-copy">
            <span className="eyebrow">Better, together</span>
            <h2>Good writing can open a conversation.</h2>
            <p>
              The community is a place to respond to articles, exchange
              perspectives, join topic discussions, and share the sort of
              everyday conversations that make the internet feel human.
            </p>
            <Link className="button button-primary" to="/community">
              Join the conversation <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
          <div className="community-points" aria-label="Community activities">
            <div className="community-point">
              <MessageCircle size={17} aria-hidden="true" /> Reader responses
            </div>
            <div className="community-point">
              <MessagesSquare size={17} aria-hidden="true" /> Topic discussions
            </div>
            <div className="community-point">
              <Users size={17} aria-hidden="true" /> Casual conversations
            </div>
            <div className="community-point">
              <ArrowUpRight size={17} aria-hidden="true" /> Shared perspectives
            </div>
          </div>
        </div>
      </section>

      <section className="membership-section">
        <div className="section-wrap membership-panel">
          <div className="membership-copy">
            <span className="eyebrow">A closer read</span>
            <h2>Support the work. Be part of what comes next.</h2>
            <p>
              Explore the membership plans currently offered by the
              publication. Eligible members-only writing is unlocked only
              after the server confirms payment.
            </p>
          </div>
          <Link className="button button-light" to="/membership">
            View membership options <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="newsletter-section" id="newsletter">
        <div className="section-wrap newsletter-inner">
          <div>
            <span className="eyebrow">A letter, occasionally</span>
            <h2>A good thought for your inbox.</h2>
            <p>
              New writing, small discoveries, and an invitation to keep the
              conversation going.
            </p>
          </div>
          <NewsletterForm />
        </div>
      </section>
    </>
  )
}

export default HomePage
