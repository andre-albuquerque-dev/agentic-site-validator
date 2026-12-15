/** Unit tests for the page's languages: the declared tag, the language of the text and the alternates. */
import { describe, expect, it } from 'vitest';
import { canonicalTag, languageOf, primaryLanguage, textLanguage } from './language.ts';

/** The same short store notice in each language, so the words differ and the topic does not. */
const SAMPLES: Record<string, string> = {
  en: 'The store offers fast delivery across the country. You can pay with a card, and your order arrives in a few days. There is no extra fee on the products of the summer collection, and it is possible to exchange the item up to thirty days after the purchase.',
  pt: 'A loja oferece entrega rápida para todo o Brasil. Você pode pagar com Pix ou cartão, e o pedido chega em poucos dias. Não há taxa extra nos produtos da coleção de verão, e também é possível trocar o item até trinta dias depois da compra. Ele foi pensado para quem tem pressa.',
  es: 'La tienda ofrece envío rápido a todo el país. Usted puede pagar con tarjeta y el pedido llega en pocos días. No hay costo extra en los productos de la colección de verano, y también es posible cambiar el artículo hasta treinta días después de la compra. Él fue pensado para quien tiene prisa.',
  fr: "La boutique propose une livraison rapide dans tout le pays. Vous pouvez payer par carte, et la commande arrive en quelques jours. Il n'y a pas de frais sur les produits de la collection d'été, et il est aussi possible d'échanger l'article sous trente jours.",
  de: 'Der Laden bietet eine schnelle Lieferung in das ganze Land. Sie können mit Karte bezahlen, und die Bestellung kommt in wenigen Tagen an. Auf die Produkte der Sommerkollektion gibt es keine Gebühr, und der Artikel kann auch nach dreißig Tagen umgetauscht werden.',
  it: "Il negozio offre una consegna rapida in tutto il paese, e questo è molto utile per chi ha fretta. Non ci sono costi aggiuntivi sui prodotti della collezione estiva, ed è anche possibile cambiare l'articolo entro trenta giorni. Gli ordini più grandi hanno la spedizione gratuita, ma solo nella città di Roma.",
};

describe('textLanguage', () => {
  it.each(Object.entries(SAMPLES))('reads %s text', (language, text) => {
    expect(textLanguage(text)?.language).toBe(language);
  });

  it('tells Portuguese from Spanish by the words they do not share', () => {
    const pt = textLanguage(SAMPLES.pt ?? '');
    const es = textLanguage(SAMPLES.es ?? '');
    expect([pt?.language, es?.language]).toEqual(['pt', 'es']);
  });

  it.each([
    ['too short', 'Comprar agora'],
    ['prices and codes', 'R$ 49,90 · SKU 12345 · 300 ml · 4x R$ 12,47'],
    ['half English, half Portuguese', `${SAMPLES.en ?? ''} ${SAMPLES.pt ?? ''}`],
  ])('says nothing for text that is %s', (_, text) => {
    expect(textLanguage(text)).toBeUndefined();
  });

  it('does not count the domain names in the text as words', () => {
    const domains =
      'loja.com.br shop.com.br example.com news.com.br app.com.br cdn.com.br www.com.br a.com.br';
    expect(textLanguage(domains)).toBeUndefined();
  });
});

describe('canonicalTag', () => {
  it.each([
    ['pt-BR', 'pt-BR'],
    ['pt-br', 'pt-BR'],
    ['en_US', 'en-US'],
    [' EN ', 'en'],
    ['zh-hant-tw', 'zh-Hant-TW'],
  ])('writes %s as %s', (tag, canonical) => {
    expect(canonicalTag(tag)).toBe(canonical);
  });

  it.each(['', '   ', 'english!', 'pt-BR-'])('refuses %j', (tag) => {
    expect(canonicalTag(tag)).toBeUndefined();
  });

  it('takes the primary language of a tag', () => {
    expect(primaryLanguage('pt-BR')).toBe('pt');
    expect(primaryLanguage('zh-Hant-TW')).toBe('zh');
  });
});

describe('languageOf', () => {
  it('keeps the declared and the read language apart, each with its evidence', () => {
    const { language, evidence } = languageOf({ lang: 'en', hreflangs: [], text: SAMPLES.pt ?? '' });
    expect(language).toEqual({ declared: 'en', text: 'pt', alternates: [] });
    expect(evidence).toEqual([
      { subject: 'language:declared', signal: 'lang="en" on the html element' },
      {
        subject: 'language:text',
        signal: expect.stringMatching(/^\d+ of \d+ words are common Portuguese words$/) as unknown,
      },
    ]);
  });

  it('lists the alternates once each, without x-default', () => {
    const { language, evidence } = languageOf({
      lang: 'pt-BR',
      hreflangs: ['en', 'pt-br', 'pt-BR', 'x-default', 'not a tag'],
      text: '',
    });
    expect(language).toEqual({ declared: 'pt-BR', alternates: ['en', 'pt-BR'] });
    expect(evidence.at(-1)).toEqual({
      subject: 'language:alternates',
      signal: 'hreflang links to en, pt-BR',
    });
  });

  it('says when the lang attribute is missing or invalid', () => {
    expect(languageOf({ lang: undefined, hreflangs: [], text: '' }).evidence[0]?.signal).toBe(
      'the html element has no lang attribute',
    );
    const invalid = languageOf({ lang: 'english!', hreflangs: [], text: '' });
    expect(invalid.language.declared).toBeUndefined();
    expect(invalid.evidence[0]?.signal).toBe(
      'lang="english!" on the html element, which is not a valid language tag',
    );
  });
});
