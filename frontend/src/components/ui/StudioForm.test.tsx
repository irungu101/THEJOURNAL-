import '@testing-library/jest-dom/vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  ActionBar,
  Button,
  FormField,
  FormSection,
  Input,
  RadioCards,
  Select,
  Switch,
  Textarea,
} from './StudioForm'

describe('StudioForm shared components', () => {
  it('connects labels, hints and errors to form controls', () => {
    render(
      <FormField error="Enter a title." hint="Shown on the public page." label="Title" required>
        <Input defaultValue="" />
      </FormField>,
    )

    const input = screen.getByLabelText(/Title/)
    expect(input).toHaveClass('studio-form-control')
    expect(input).toBeInTheDocument()
    expect(screen.getByText('Shown on the public page.')).toBeInTheDocument()
    expect(screen.getByText('Enter a title.')).toBeInTheDocument()
  })

  it('renders textarea and select controls with shared styling', () => {
    render(
      <>
        <FormField label="Notes">
          <Textarea />
        </FormField>
        <FormField label="Kind">
          <Select defaultValue="a">
            <option value="a">Option A</option>
          </Select>
        </FormField>
      </>,
    )
    expect(screen.getByLabelText('Notes')).toHaveClass('studio-form-textarea')
    expect(screen.getByLabelText('Kind')).toHaveClass('studio-form-control')
  })

  it('toggles the shared switch', () => {
    const onChange = vi.fn()
    render(
      <Switch
        checked={false}
        description="Stop sales when the event starts."
        label="Stop sales"
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByLabelText(/Stop sales/))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('selects a radio card', () => {
    const onChange = vi.fn()
    render(
      <RadioCards
        legend="Destination type"
        name="destination"
        onChange={onChange}
        options={[
          { value: 'internal', label: 'Internal path' },
          { value: 'external', label: 'External website' },
        ]}
        value="internal"
      />,
    )

    fireEvent.click(screen.getByLabelText('External website'))
    expect(onChange).toHaveBeenCalledWith('external')
    expect(screen.getByLabelText('Internal path').closest('label')).toHaveClass(
      'is-selected',
    )
  })

  it('renders a form section with an action bar and button states', () => {
    render(
      <FormSection description="Helpful context." title="Details">
        <ActionBar>
          <Button loading>Save</Button>
          <Button variant="secondary">Cancel</Button>
        </ActionBar>
      </FormSection>,
    )

    expect(screen.getByRole('heading', { name: 'Details' })).toBeInTheDocument()
    expect(screen.getByText('Helpful context.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveClass(
      'is-secondary',
    )
  })
})
