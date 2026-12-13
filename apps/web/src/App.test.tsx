import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from './App.tsx';

describe('App', () => {
  it('renders the product name as the main heading', () => {
    expect(renderToStaticMarkup(<App />)).toContain('<h1>Agentic Site Validator</h1>');
  });
});
