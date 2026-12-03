import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Field, Input } from './ui';

describe('Field', () => {
  it('links its label to the control', () => {
    render(
      <Field label="Company Name">
        <Input />
      </Field>,
    );
    expect(screen.getByLabelText('Company Name')).toBeInstanceOf(HTMLInputElement);
  });

  it('keeps an id the control already has', () => {
    render(
      <Field label="GSTIN">
        <Input id="gstin-input" />
      </Field>,
    );
    expect(screen.getByLabelText('GSTIN')).toHaveAttribute('id', 'gstin-input');
  });

  it('describes the control with its error and marks it invalid', () => {
    render(
      <Field label="GSTIN" error="GSTIN must be 15 characters">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('GSTIN');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('GSTIN must be 15 characters');
    expect(screen.getByRole('alert')).toHaveTextContent('GSTIN must be 15 characters');
  });

  it('uses a custom label class while keeping the link', () => {
    render(
      <Field label="Qty" labelClassName="compact">
        <Input />
      </Field>,
    );
    const label = screen.getByText('Qty');
    expect(label).toHaveClass('compact');
    expect(screen.getByLabelText('Qty')).toBeInstanceOf(HTMLInputElement);
  });
});
