import type { Article, ArticleBlock } from '../../types/article'
import { editorialPhotos } from './photos'

const promisesStory: ArticleBlock[] = [
  {
    type: 'paragraph',
    text: 'Public promises are easy to dismiss as soon as they are made. We have all heard language that sounds certain in the moment and vague a week later. But I do not think the answer is to become so cynical that no commitment can surprise us. Cynicism can let public language off the hook just as easily as unearned trust can.',
  },
  {
    type: 'paragraph',
    text: 'A promise is more than a sentence about the future. It asks for our attention now: our patience, our hope, sometimes our willingness to wait. That is why the language of governance deserves more than applause or a quick dismissal. It deserves questions that follow the words into the work.',
  },
  {
    type: 'heading',
    text: 'Listen for the work beneath the words',
  },
  {
    type: 'paragraph',
    text: 'I find it helpful to listen for the distance between an intention and a mechanism. A goal says what someone hopes will change. A plan begins to name the decisions, responsibilities and time that change may require. Neither is proof of success, but the distinction gives us something clearer to return to than a slogan.',
  },
  {
    type: 'paragraph',
    text: 'The questions need not belong to experts alone. We can ask who is affected by a decision, who has had a chance to shape it, and how people will know whether anything has changed. Those are not hostile questions. They are part of taking public life seriously.',
  },
  {
    type: 'list',
    items: [
      'Who is responsible for the next step?',
      'Whose experience is missing from the conversation?',
      'How will the public hear what changed—and what did not?',
    ],
  },
  {
    type: 'paragraph',
    text: 'Accountability is not a demand that every complicated problem have an immediate answer. It is a habit of returning to the question, making room for what has been learned, and being honest about what remains unresolved. In that sense, listening is not passive. It is how a public keeps its place in decisions made in its name.',
  },
  {
    type: 'heading',
    text: 'Trust is built in the follow-through',
  },
  {
    type: 'paragraph',
    text: 'This is not an argument for suspicion as a permanent mood. It is an invitation to treat public words as the beginning of a conversation rather than its conclusion. A promise can open a possibility; the work that follows tells us whether that possibility is being taken seriously.',
  },
  {
    type: 'paragraph',
    text: 'Perhaps the politics of promises is really the politics of what we choose to remember. Which commitments stay with us, and what would make their follow-through visible? Asking that together is one small way to keep public life open to the people it is meant to serve.',
  },
]

const articles: Article[] = [
  {
    id: 'sample-promises-01',
    slug: 'the-politics-of-promises',
    title: 'The Politics of Promises',
    excerpt:
      'A public promise is more than a line about the future. It is an invitation to ask what follow-through should look like.',
    content: promisesStory,
    photo: editorialPhotos.differentViews,
    category: 'Politics & Governance',
    tags: ['public life', 'governance', 'accountability'],
    author: 'The Journal',
    publishedAt: '2026-11-12',
    readingTime: 4,
    featured: true,
    status: 'published',
    isSample: true,
    access: { type: 'FREE' },
  },
  {
    id: 'sample-culture-power-02',
    slug: 'what-culture-teaches-us-about-power',
    title: 'What Culture Teaches Us About Power',
    excerpt:
      'The rituals we inherit and the stories we repeat can make power feel natural—or give us reason to question it.',
    photo: editorialPhotos.home,
    category: 'Culture & Society',
    tags: ['culture', 'power', 'public life'],
    author: 'The Journal',
    publishedAt: '2026-11-09',
    readingTime: 6,
    featured: false,
    status: 'published',
    isSample: true,
    access: {
      type: 'REGISTERED',
      previewContent: [
        {
          type: 'paragraph',
          text: 'Culture is not only what we celebrate. It is also the collection of habits and stories that can make an arrangement feel inevitable. I keep thinking about how often power becomes hardest to see when it is woven into ordinary life.',
        },
        {
          type: 'paragraph',
          text: 'The stories passed between generations can hold care, memory and belonging. They can also carry rules about who should speak, who should serve, and whose version of an event is remembered. Noticing both does not require us to reject where we come from.',
        },
        {
          type: 'heading',
          text: 'The familiar is worth looking at twice',
        },
      ],
    },
  },
  {
    id: 'sample-normalised-03',
    slug: 'the-things-we-have-normalised',
    title: 'The Things We Have Normalised',
    excerpt:
      'A personal reading of the habits we excuse, the silences we keep, and what they ask of our shared responsibility.',
    photo: editorialPhotos.life,
    category: 'Social Commentary',
    tags: ['public life', 'social norms', 'responsibility'],
    author: 'The Journal',
    publishedAt: '2026-11-06',
    readingTime: 5,
    featured: false,
    status: 'published',
    isSample: true,
    access: {
      type: 'METERED_PREVIEW',
      previewBoundary: 'After the opening reflection',
      previewContent: [
        {
          type: 'paragraph',
          text: 'Normal can be a useful word. It helps us move through a day without renegotiating every small decision. It can also make a choice feel too settled to examine, especially when the cost of that choice falls unevenly.',
        },
        {
          type: 'paragraph',
          text: 'I am less interested in listing what is wrong than in asking what we have stopped noticing. Which routines are held together by someone else’s unrecognized labour? Which public discomforts have become background noise because they are not ours to carry?',
        },
        {
          type: 'heading',
          text: 'A habit is not beyond question',
        },
      ],
    },
  },
  {
    id: 'sample-narrative-04',
    slug: 'who-gets-to-shape-the-narrative',
    title: 'Who Gets to Shape the Narrative?',
    excerpt:
      'A case for looking beyond the loudest voice when we decide which stories count as the public record.',
    photo: editorialPhotos.conversations,
    category: 'Opinion & Criticism',
    tags: ['public life', 'narratives', 'media'],
    author: 'The Journal',
    publishedAt: '2026-11-02',
    readingTime: 6,
    featured: false,
    status: 'published',
    isSample: true,
    access: {
      type: 'ONE_TIME_PURCHASE',
      priceCents: 350,
      currency: 'USD',
      previewContent: [
        {
          type: 'paragraph',
          text: 'Every public story has a frame: a beginning, a point of view, and details that make it in or stay outside. That frame is not automatically a failure of fairness. It is a reason to ask who had the power to choose it.',
        },
        {
          type: 'paragraph',
          text: 'The loudest account can become the easiest one to repeat. But repetition is not the same as completeness, and visibility is not the same as having been heard. I want to read with enough patience to notice what a familiar version leaves unresolved.',
        },
        {
          type: 'heading',
          text: 'Read the frame, not only the headline',
        },
      ],
    },
  },
  {
    id: 'sample-conversations-05',
    slug: 'the-conversations-we-avoid',
    title: 'The Conversations We Avoid',
    excerpt:
      'What we call private can shape women’s public choices, and what we dare to ask of one another.',
    photo: editorialPhotos.hero,
    category: 'Feminism & Womanhood',
    tags: ['gender', 'womanhood', 'public life'],
    author: 'The Journal',
    publishedAt: '2026-10-29',
    readingTime: 5,
    featured: false,
    status: 'published',
    isSample: true,
    access: {
      type: 'MEMBERS_ONLY',
      membershipRequirement: 'An active Journal membership',
      previewContent: [
        {
          type: 'paragraph',
          text: 'Some of the rules women learn are never announced as rules. They arrive as advice about being agreeable, careful, grateful, or easy to work with. Many of those lessons are offered with love; that does not make them beyond question.',
        },
        {
          type: 'paragraph',
          text: 'I wonder what could change if we spoke more openly about the expectations we inherit and the ones we choose to keep. The conversation is not a contest between women who make different choices. It is a chance to ask whether each of us has room to make one at all.',
        },
        {
          type: 'heading',
          text: 'Make room for a more honest question',
        },
      ],
    },
  },
  {
    id: 'sample-headlines-06',
    slug: 'beyond-the-headlines',
    title: 'Beyond the Headlines',
    excerpt:
      'A reflection on the distance between being informed and understanding what an issue asks of us.',
    photo: editorialPhotos.attention,
    category: 'Ideas & Reflections',
    tags: ['public life', 'media literacy', 'reflection'],
    author: 'The Journal',
    publishedAt: '2026-10-26',
    readingTime: 4,
    featured: false,
    status: 'published',
    isSample: true,
    access: {
      type: 'MEMBER_OR_PURCHASE',
      priceCents: 400,
      currency: 'USD',
      membershipRequirement: 'An active Journal membership',
      previewContent: [
        {
          type: 'paragraph',
          text: 'Being informed and understanding are not always the same thing. A headline can bring an issue close enough to notice, while leaving its history, its limits, and the people living with its consequences outside the frame.',
        },
        {
          type: 'paragraph',
          text: 'I am trying to leave a little room between seeing a claim and repeating it. What do I know, what am I assuming, and whose perspective would help me understand the question more fully? Those pauses do not make a person an expert. They make certainty a little less automatic.',
        },
        {
          type: 'heading',
          text: 'Attention is part of interpretation',
        },
      ],
    },
  },
]

export { articles }

export const featuredArticle = articles.find((article) => article.featured)

export const publishedArticles = articles
  .filter((article) => article.status === 'published')
  .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
