import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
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
import type { DeliveryArea, PickupPoint, StudioShopSettings } from '../features/cart/shopApi'
import { formatKes } from '../lib/money'
import './StudioShop.css'

function StudioShopSettingsPage() {
  const [settings, setSettings] = useState<StudioShopSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  const [points, setPoints] = useState<PickupPoint[]>([])
  const [areas, setAreas] = useState<DeliveryArea[]>([])
  const [pointDraft, setPointDraft] = useState({
    name: '',
    address: '',
    phone: '',
    map_url: '',
    hours: '',
    notes: '',
  })
  const [areaDraft, setAreaDraft] = useState({ name: '', fee: '', estimated_time: '' })
  const [pointError, setPointError] = useState('')
  const [areaError, setAreaError] = useState('')

  const loadPointsAndAreas = useCallback(async () => {
    try {
      const [pointData, areaData] = await Promise.all([
        shopApi.getPickupPoints(),
        shopApi.getDeliveryAreas(),
      ])
      setPoints(pointData.filter((point) => point.is_active))
      setAreas(areaData.filter((area) => area.is_active))
    } catch {
      // Lists stay as they are; saving the main form still works.
    }
  }, [])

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
    void loadPointsAndAreas()
    return () => {
      active = false
    }
  }, [loadPointsAndAreas])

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
        free_delivery_threshold: settings.free_delivery_threshold || null,
        minimum_order: settings.minimum_order || null,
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

  async function addPoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPointError('')
    if (!pointDraft.name.trim()) {
      setPointError('Enter a name for this pickup point.')
      return
    }
    if (!pointDraft.address.trim()) {
      setPointError('Enter the pickup address.')
      return
    }
    try {
      if (pointDraft.map_url.trim() && !/^https?:\/\//i.test(pointDraft.map_url.trim())) {
        setPointError('Enter a map link that starts with https://.')
        return
      }
      await shopApi.createPickupPoint({
        name: pointDraft.name.trim(),
        address: pointDraft.address.trim(),
        phone: pointDraft.phone.trim(),
        map_url: pointDraft.map_url.trim(),
        hours: pointDraft.hours.trim(),
        notes: pointDraft.notes.trim(),
      })
      setPointDraft({ name: '', address: '', phone: '', map_url: '', hours: '', notes: '' })
      setSavedMessage('Pickup point added.')
      await loadPointsAndAreas()
    } catch (caught) {
      setPointError(caught instanceof ApiError ? caught.message : 'The pickup point could not be added.')
    }
  }

  async function removePoint(point: PickupPoint) {
    if (!window.confirm(`Remove pickup point “${point.name}”?`)) return
    setPointError('')
    try {
      await shopApi.deactivatePickupPoint(point.id)
      await loadPointsAndAreas()
    } catch (caught) {
      setPointError(caught instanceof ApiError ? caught.message : 'The pickup point could not be removed.')
    }
  }

  async function addArea(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAreaError('')
    const fee = Number(areaDraft.fee)
    if (!areaDraft.name.trim()) {
      setAreaError('Enter a delivery area name, for example Nairobi CBD.')
      return
    }
    if (!Number.isFinite(fee) || fee < 0 || fee !== Math.floor(fee)) {
      setAreaError('Enter a whole-shilling delivery fee of zero or more.')
      return
    }
    try {
      await shopApi.createDeliveryArea({
        name: areaDraft.name.trim(),
        fee: String(fee),
        estimated_time: areaDraft.estimated_time.trim(),
      })
      setAreaDraft({ name: '', fee: '', estimated_time: '' })
      setSavedMessage('Delivery area added.')
      await loadPointsAndAreas()
    } catch (caught) {
      setAreaError(caught instanceof ApiError ? caught.message : 'The delivery area could not be added.')
    }
  }

  async function removeArea(area: DeliveryArea) {
    if (!window.confirm(`Remove delivery area “${area.name}”?`)) return
    setAreaError('')
    try {
      await shopApi.deactivateDeliveryArea(area.id)
      await loadPointsAndAreas()
    } catch (caught) {
      setAreaError(caught instanceof ApiError ? caught.message : 'The delivery area could not be removed.')
    }
  }

  return (
    <section className="studio-section-page studio-shop-page studio-shop-page-wide">
      <header className="studio-page-heading">
        <span className="studio-eyebrow">Shop</span>
        <h1>Pickup and delivery</h1>
        <p>Pickup points, delivery areas and the message buyers see after paying.</p>
      </header>
      <StudioShopTabs />

      <StudioSuccessNotice
        notice={savedMessage ? { message: savedMessage } : null}
        onDismiss={() => setSavedMessage('')}
      />

      {loading && <p role="status">Loading shop settings…</p>}
      {error && <p className="studio-form-error" role="alert">{error}</p>}

      <FormSection
        description="Buyers choose one of these places at checkout. Each order keeps the pickup point it was placed with."
        title="Pickup points"
      >
        {points.length === 0 ? (
          <p className="studio-form-hint">No pickup points yet. Add your first point below.</p>
        ) : (
          <ul className="studio-shop-points">
            {points.map((point) => (
              <li className="studio-shop-point-card" key={point.id}>
                <header>
                  <strong>{point.name}</strong>
                  <Button
                    aria-label={`Remove ${point.name}`}
                    onClick={() => void removePoint(point)}
                    type="button"
                    variant="secondary"
                  >
                    <Trash2 aria-hidden="true" size={14} /> Remove
                  </Button>
                </header>
                <small>{point.address}</small>
                {point.phone && <small>Phone: {point.phone}</small>}
                {point.map_url && (
                  <small>
                    <a href={point.map_url} rel="noreferrer noopener" target="_blank">
                      Map link
                    </a>
                  </small>
                )}
                {point.hours && <small>Hours: {point.hours}</small>}
                {point.notes && <small>{point.notes}</small>}
              </li>
            ))}
          </ul>
        )}
        {pointError && <p className="studio-form-error" role="alert">{pointError}</p>}
        <form className="studio-shop-point-form" onSubmit={(event) => void addPoint(event)}>
          <FormField label="Pickup point name">
            <Input
              aria-label="Pickup point name"
              onChange={(event) => setPointDraft((d) => ({ ...d, name: event.target.value }))}
              placeholder="Nairobi CBD"
              value={pointDraft.name}
            />
          </FormField>
          <FormField label="Address">
            <Input
              aria-label="Pickup address"
              onChange={(event) => setPointDraft((d) => ({ ...d, address: event.target.value }))}
              placeholder="Kenyatta Avenue, Nairobi"
              value={pointDraft.address}
            />
          </FormField>
          <FormField label="Phone">
            <Input
              aria-label="Pickup phone"
              onChange={(event) => setPointDraft((d) => ({ ...d, phone: event.target.value }))}
              placeholder="0712 345 678"
              value={pointDraft.phone}
            />
          </FormField>
          <FormField label="Hours">
            <Input
              aria-label="Pickup hours"
              onChange={(event) => setPointDraft((d) => ({ ...d, hours: event.target.value }))}
              placeholder="Mon–Fri, 9:00–17:00"
              value={pointDraft.hours}
            />
          </FormField>
          <FormField hint="Optional. Starts with https://." label="Map link">
            <Input
              aria-label="Pickup map link"
              onChange={(event) => setPointDraft((d) => ({ ...d, map_url: event.target.value }))}
              placeholder="https://maps.google.com/..."
              value={pointDraft.map_url}
            />
          </FormField>
          <FormField label="Notes (optional)">
            <Input
              aria-label="Pickup notes"
              onChange={(event) => setPointDraft((d) => ({ ...d, notes: event.target.value }))}
              placeholder="Ask at the front desk"
              value={pointDraft.notes}
            />
          </FormField>
          <Button type="submit" variant="secondary">
            <Plus aria-hidden="true" size={15} /> Add pickup point
          </Button>
        </form>
      </FormSection>

      {settings && (
        <form className="studio-form-stack" noValidate onSubmit={(event) => void handleSubmit(event)}>
          <FormSection
            description="Turn delivery on to show it at checkout. Add areas with their own fees, or leave them empty to use one flat fee."
            title="Delivery"
          >
            <Switch
              checked={settings.delivery_enabled}
              description="Show Delivery as an option at checkout."
              label="Offer delivery"
              onChange={(checked) => update('delivery_enabled', checked)}
            />
            {areas.length === 0 ? (
              <FormField label="Flat delivery fee (KES)">
                <Input
                  aria-label="Flat delivery fee (KES)"
                  disabled={!settings.delivery_enabled}
                  inputMode="numeric"
                  onChange={(event) => update('delivery_fee', event.target.value)}
                  type="number"
                  value={settings.delivery_fee}
                />
              </FormField>
            ) : (
              <ul className="studio-shop-points">
                {areas.map((area) => (
                  <li className="studio-shop-point-card" key={area.id}>
                    <header>
                      <strong>
                        {area.name} · {formatKes(area.fee)}
                        {area.estimated_time ? ` · ${area.estimated_time}` : ''}
                      </strong>
                      <Button
                        aria-label={`Remove ${area.name}`}
                        onClick={() => void removeArea(area)}
                        type="button"
                        variant="secondary"
                      >
                        <Trash2 aria-hidden="true" size={14} /> Remove
                      </Button>
                    </header>
                  </li>
                ))}
              </ul>
            )}
            <div className="studio-form-grid">
              <FormField
                hint="Optional. Delivery is free when the items in the cart reach this amount."
                label="Free delivery for orders above (KES)"
              >
                <Input
                  aria-label="Free delivery threshold (KES)"
                  inputMode="numeric"
                  onChange={(event) =>
                    update('free_delivery_threshold', event.target.value.trim() || null)
                  }
                  placeholder="Leave empty for no free delivery"
                  type="number"
                  value={settings.free_delivery_threshold ?? ''}
                />
              </FormField>
              <FormField
                hint="Optional. Orders below this amount cannot check out."
                label="Minimum order (KES)"
              >
                <Input
                  aria-label="Minimum order (KES)"
                  inputMode="numeric"
                  onChange={(event) => update('minimum_order', event.target.value.trim() || null)}
                  placeholder="Leave empty for no minimum"
                  type="number"
                  value={settings.minimum_order ?? ''}
                />
              </FormField>
            </div>
            {areaError && <p className="studio-form-error" role="alert">{areaError}</p>}
            <form className="studio-shop-point-form" onSubmit={(event) => void addArea(event)}>
              <FormField label="Delivery area name">
                <Input
                  aria-label="Delivery area name"
                  onChange={(event) => setAreaDraft((d) => ({ ...d, name: event.target.value }))}
                  placeholder="Nairobi CBD"
                  value={areaDraft.name}
                />
              </FormField>
              <FormField label="Fee (KES)">
                <Input
                  aria-label="Delivery area fee (KES)"
                  inputMode="numeric"
                  onChange={(event) => setAreaDraft((d) => ({ ...d, fee: event.target.value }))}
                  placeholder="200"
                  value={areaDraft.fee}
                />
              </FormField>
              <FormField hint="Shown to buyers, for example 1 to 2 days." label="Estimated time">
                <Input
                  aria-label="Delivery area estimated time"
                  onChange={(event) =>
                    setAreaDraft((d) => ({ ...d, estimated_time: event.target.value }))
                  }
                  placeholder="1 to 2 days"
                  value={areaDraft.estimated_time}
                />
              </FormField>
              <Button type="submit" variant="secondary">
                <Plus aria-hidden="true" size={15} /> Add delivery area
              </Button>
            </form>
          </FormSection>

          <FormSection title="After payment">
            <FormField
              hint="Shown on the order receipt and in the confirmation email."
              label="Confirmation time message"
            >
              <Input
                aria-label="Confirmation time message"
                maxLength={120}
                onChange={(event) => update('confirmation_time_message', event.target.value)}
                placeholder="within 1 to 2 hours"
                type="text"
                value={settings.confirmation_time_message}
              />
            </FormField>
            <FormField hint="Low stock alerts use this number." label="Low stock threshold">
              <Input
                aria-label="Low stock threshold"
                min={0}
                onChange={(event) => update('low_stock_threshold', Number(event.target.value) || 0)}
                type="number"
                value={settings.low_stock_threshold}
              />
            </FormField>
          </FormSection>

          <FormSection title="Old collection details (kept for older orders)">
            <div className="studio-form-grid">
              <FormField label="Collection address" wide>
                <Textarea
                  aria-label="Collection address"
                  onChange={(event) => update('collection_address', event.target.value)}
                  rows={2}
                  value={settings.collection_address}
                />
              </FormField>
              <FormField label="Collection hours">
                <Input
                  aria-label="Collection hours"
                  onChange={(event) => update('collection_hours', event.target.value)}
                  type="text"
                  value={settings.collection_hours}
                />
              </FormField>
              <FormField label="Instructions (optional)">
                <Input
                  aria-label="Collection instructions"
                  onChange={(event) => update('instructions', event.target.value)}
                  type="text"
                  value={settings.instructions}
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
