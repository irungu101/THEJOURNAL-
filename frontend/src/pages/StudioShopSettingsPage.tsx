import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  Switch,
  Textarea,
} from '../components/ui/StudioForm'
import { ApiError } from '../features/auth/apiClient'
import { StudioSuccessNotice } from '../components/ui/StudioSuccessNotice'
import { StudioShopTabs } from '../features/cart/StudioShopTabs'
import { shopApi } from '../features/cart/shopApi'
import type { StudioShopSettings } from '../features/cart/shopApi'
import './StudioShop.css'

function StudioShopSettingsPage() {
  const [settings, setSettings] = useState<StudioShopSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')

  useEffect(() => {
    let active = true
    shopApi
      .getStudioSettings()
      .then((value) => {
        if (active) setSettings(value)
      })
      .catch((caught) => {
        if (active) {
          setError(caught instanceof ApiError ? caught.message : 'Shop settings could not be loaded.')
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  function update<K extends keyof StudioShopSettings>(key: K, value: StudioShopSettings[K]) {
    setSavedMessage('')
    setSettings((current) => (current ? { ...current, [key]: value } : current))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!settings) return
    setError('')
    setSavedMessage('')
    setSaving(true)
    try {
      const updated = await shopApi.updateStudioSettings({
        collection_address: settings.collection_address,
        collection_hours: settings.collection_hours,
        instructions: settings.instructions,
        confirmation_time_message: settings.confirmation_time_message,
        delivery_enabled: settings.delivery_enabled,
        delivery_fee: settings.delivery_fee,
        low_stock_threshold: settings.low_stock_threshold,
      })
      setSettings(updated)
      setSavedMessage('Shop settings saved.')
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Shop settings could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="studio-section-page studio-shop-page">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Shop</span>
        <h1>Shop settings</h1>
        <p>Pickup details, delivery options and the message buyers see after paying.</p>
      </header>
      <StudioShopTabs />

      <StudioSuccessNotice
        notice={savedMessage ? { message: savedMessage } : null}
        onDismiss={() => setSavedMessage('')}
      />

      {loading && <p role="status">Loading shop settings…</p>}
      {error && <p className="studio-form-error" role="alert">{error}</p>}

      {settings && (
        <form className="studio-form-stack" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <FormSection title="Pick up">
            <div className="studio-form-grid">
              <FormField label="Collection address" wide>
                <Textarea
                  onChange={(event) => update('collection_address', event.target.value)}
                  rows={3}
                  value={settings.collection_address}
                />
              </FormField>
              <FormField label="Collection hours">
                <Input
                  onChange={(event) => update('collection_hours', event.target.value)}
                  placeholder="Mon–Fri, 9:00–17:00"
                  type="text"
                  value={settings.collection_hours}
                />
              </FormField>
              <FormField label="Instructions (optional)">
                <Input
                  onChange={(event) => update('instructions', event.target.value)}
                  type="text"
                  value={settings.instructions}
                />
              </FormField>
            </div>
          </FormSection>

          <FormSection title="After payment">
            <FormField
              hint="Shown on the order receipt and in the confirmation email."
              label="Confirmation time message"
            >
              <Input
                maxLength={120}
                onChange={(event) => update('confirmation_time_message', event.target.value)}
                placeholder="within 1 to 2 hours"
                type="text"
                value={settings.confirmation_time_message}
              />
            </FormField>
          </FormSection>

          <FormSection title="Delivery">
            <Switch
              checked={settings.delivery_enabled}
              description="Show Delivery as an option at checkout."
              label="Offer delivery"
              onChange={(checked) => update('delivery_enabled', checked)}
            />
            <div className="studio-form-grid">
              <FormField label="Delivery fee (KES)">
                <Input
                  disabled={!settings.delivery_enabled}
                  inputMode="numeric"
                  onChange={(event) => update('delivery_fee', event.target.value)}
                  type="number"
                  value={settings.delivery_fee}
                />
              </FormField>
              <FormField hint="Low stock alerts use this number." label="Low stock threshold">
                <Input
                  min={0}
                  onChange={(event) =>
                    update('low_stock_threshold', Number(event.target.value) || 0)
                  }
                  type="number"
                  value={settings.low_stock_threshold}
                />
              </FormField>
            </div>
          </FormSection>

          <ActionBar>
            <Button loading={saving} type="submit" variant="primary">
              {saving ? 'Saving…' : 'Save shop settings'}
            </Button>
          </ActionBar>
        </form>
      )}
    </section>
  )
}

export default StudioShopSettingsPage
