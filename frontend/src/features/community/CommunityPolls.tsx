import { BarChart3, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ApiError } from '../auth/apiClient'
import { communityExtras } from './communityExtras'
import type { CommunityPoll } from './communityExtras'

export function CommunityPolls({ slug, canCreate }: { slug: string; canCreate: boolean }) {
  const [polls, setPolls] = useState<CommunityPoll[]>([])
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [question, setQuestion] = useState('')
  const [options, setOptions] = useState<string[]>(['', ''])
  const [closesAt, setClosesAt] = useState('')

  const load = useCallback(async () => {
    try {
      const data = await communityExtras.getPolls(slug)
      setPolls(data.results)
    } catch {
      setPolls([])
    }
  }, [slug])

  useEffect(() => {
    void load()
  }, [load])

  async function vote(poll: CommunityPoll, optionId: number) {
    setError('')
    setBusyId(poll.id)
    try {
      const updated = await communityExtras.votePoll(poll.id, optionId)
      setPolls((current) => current.map((item) => (item.id === updated.id ? updated : item)))
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Your vote could not be saved.')
    } finally {
      setBusyId(null)
    }
  }

  async function createPoll() {
    setError('')
    const clean = options.map((option) => option.trim()).filter(Boolean)
    if (!question.trim()) {
      setError('Enter a poll question.')
      return
    }
    if (clean.length < 2) {
      setError('Add at least two options.')
      return
    }
    try {
      const payload: { question: string; options: string[]; closes_at?: string } = {
        question: question.trim(),
        options: clean,
      }
      if (closesAt) payload.closes_at = new Date(closesAt).toISOString()
      await communityExtras.createPoll(slug, payload)
      setQuestion('')
      setOptions(['', ''])
      setClosesAt('')
      setCreating(false)
      await load()
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'The poll could not be created.')
    }
  }

  if (!canCreate && polls.length === 0) return null

  return (
    <section aria-label="Polls" className="community-polls">
      {polls.map((poll) => (
        <article className="community-poll" key={poll.id}>
          <header>
            <BarChart3 aria-hidden="true" size={15} />
            <strong>{poll.question}</strong>
            {poll.closed && <span className="community-poll-closed">Closed</span>}
          </header>
          <div className="community-poll-options">
            {poll.options.map((option) => {
              const share = poll.total_votes ? Math.round(((option.votes ?? 0) / poll.total_votes) * 100) : 0
              const isChoice = poll.voted_option_id === option.id
              return poll.show_results ? (
                <div className={`community-poll-result${isChoice ? ' is-choice' : ''}`} key={option.id}>
                  <span>
                    {option.text} · {option.votes ?? 0} ({share}%)
                  </span>
                  <i style={{ width: `${share}%` }} aria-hidden="true" />
                </div>
              ) : (
                <button
                  className="community-poll-vote"
                  disabled={busyId === poll.id || poll.closed}
                  key={option.id}
                  onClick={() => void vote(poll, option.id)}
                  type="button"
                >
                  {option.text}
                </button>
              )
            })}
          </div>
          {poll.show_results && poll.total_votes !== null && (
            <p className="community-poll-meta">{poll.total_votes} vote{poll.total_votes === 1 ? '' : 's'}</p>
          )}
        </article>
      ))}

      {canCreate && (
        <div className="community-poll-create">
          {!creating ? (
            <button className="community-poll-add" onClick={() => setCreating(true)} type="button">
              <Plus aria-hidden="true" size={14} /> Create a poll
            </button>
          ) : (
            <div className="community-poll-form">
              <label>
                Question
                <input onChange={(event) => setQuestion(event.target.value)} value={question} />
              </label>
              {options.map((option, index) => (
                <label key={index}>
                  Option {index + 1}
                  <input
                    onChange={(event) =>
                      setOptions((current) =>
                        current.map((value, position) => (position === index ? event.target.value : value)),
                      )
                    }
                    value={option}
                  />
                </label>
              ))}
              {options.length < 5 && (
                <button
                  className="community-poll-add"
                  onClick={() => setOptions((current) => [...current, ''])}
                  type="button"
                >
                  <Plus aria-hidden="true" size={13} /> Add option
                </button>
              )}
              <label>
                Closes at (optional)
                <input onChange={(event) => setClosesAt(event.target.value)} type="datetime-local" value={closesAt} />
              </label>
              <div className="community-poll-form-actions">
                <button className="button button-primary" onClick={() => void createPoll()} type="button">
                  Post poll
                </button>
                <button className="button button-outline" onClick={() => setCreating(false)} type="button">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p className="community-poll-error" role="alert">{error}</p>}
    </section>
  )
}
