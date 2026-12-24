import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { communityExtras } from '../features/community/communityExtras'
import type { CommunityThemeSettings } from '../features/community/communityExtras'
import CommunityOwnerTools from './CommunityOwnerTools'

const baseSettings: CommunityThemeSettings = {
  name: 'The Community',
  tagline: 'A quiet corner',
  welcome_message: 'Welcome.',
  emoji: '💬',
  theme_preset: 'LILAC',
  theme: { accent: '#6D4AA6', background: '#F6F2FB', surface: '#FFFFFF', text: '#2D1B45' },
  appearance: {
    background_color: '',
    background_image_url: '',
    overlay_opacity: 55,
    background_position: 'CENTER',
    message_style: 'BUBBLE',
  },
}

function renderTools() {
  return render(
    <MemoryRouter>
      <CommunityOwnerTools section="settings" />
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Community chat appearance controls', () => {
  it('shows the appearance controls and saves the chosen look for members', async () => {
    vi.spyOn(communityExtras, 'getSettings').mockResolvedValue(baseSettings)
    vi.spyOn(communityExtras, 'getOwnerChannels').mockResolvedValue({ results: [] })
    const update = vi.spyOn(communityExtras, 'updateSettings').mockImplementation(
      async (payload) => ({
        ...baseSettings,
        theme_preset: String(payload.theme_preset ?? 'LILAC'),
        appearance: payload.appearance as CommunityThemeSettings['appearance'],
      }),
    )

    renderTools()

    expect(await screen.findByLabelText('Background colour')).toBeInTheDocument()
    expect(screen.getByLabelText('Overlay strength')).toBeInTheDocument()
    expect(screen.getByLabelText('Message style')).toBeInTheDocument()
    expect(screen.getByLabelText('Upload background image')).toBeInTheDocument()
    expect(screen.getByLabelText('Theme preview')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Background colour'), { target: { value: '#102030' } })
    fireEvent.change(screen.getByLabelText('Message style'), { target: { value: 'MINIMAL' } })
    fireEvent.change(screen.getByLabelText('Overlay strength'), { target: { value: '80' } })
    fireEvent.change(screen.getByLabelText('Image position'), { target: { value: 'TOP' } })
    fireEvent.change(screen.getByLabelText('Background image URL'), {
      target: { value: 'https://cdn.example.test/room.jpg' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save community settings' }))

    await waitFor(() => expect(update).toHaveBeenCalled())
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        appearance: {
          background_color: '#102030',
          background_image_url: 'https://cdn.example.test/room.jpg',
          overlay_opacity: 80,
          background_position: 'TOP',
          message_style: 'MINIMAL',
        },
      }),
    )
    expect(await screen.findByText('Community settings saved.')).toBeInTheDocument()
  })

  it('resets the appearance to the default look', async () => {
    vi.spyOn(communityExtras, 'getSettings').mockResolvedValue(baseSettings)
    vi.spyOn(communityExtras, 'getOwnerChannels').mockResolvedValue({ results: [] })
    const update = vi
      .spyOn(communityExtras, 'updateSettings')
      .mockResolvedValue({ ...baseSettings, theme_preset: 'LILAC' })

    renderTools()
    await screen.findByLabelText('Background colour')
    fireEvent.click(screen.getByRole('button', { name: 'Reset appearance' }))

    await waitFor(() =>
      expect(update).toHaveBeenCalledWith({ reset_appearance: true, theme_preset: 'LILAC' }),
    )
    expect(await screen.findByText('Appearance reset to the default.')).toBeInTheDocument()
  })

  it('rejects a non-image upload before calling storage', async () => {
    vi.spyOn(communityExtras, 'getSettings').mockResolvedValue(baseSettings)
    vi.spyOn(communityExtras, 'getOwnerChannels').mockResolvedValue({ results: [] })
    const upload = vi.spyOn(communityExtras, 'uploadBackgroundImage')

    renderTools()
    const input = await screen.findByLabelText('Upload background image')
    const badFile = new File(['hello'], 'notes.txt', { type: 'text/plain' })
    fireEvent.change(input, { target: { files: [badFile] } })

    expect(await screen.findByText('Choose a JPEG, PNG or WebP image.')).toBeInTheDocument()
    expect(upload).not.toHaveBeenCalled()
  })
})
