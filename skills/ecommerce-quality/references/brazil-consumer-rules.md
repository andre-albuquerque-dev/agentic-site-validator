# Brazilian consumer rules for online stores

Read this when the store sells in Brazil: prices in reais (R$) or a `.br` domain. Portuguese alone is not enough, since stores in Portugal and other countries use it too. These are signals checked against the text of the law, never legal advice. Report `failed` only when the page plainly lacks what a rule requires, and `review` whenever reading the rule takes judgment or the requirement may be met on a page the run does not visit.

## On the product page

| Rule | What it requires | What a run checks | Result |
|---|---|---|---|
| Lei 10.962/2004, art. 2º, III, added by Lei 13.543/2017 | The cash price ("preço à vista") shown prominently next to the product's image or description, in easily legible characters with a font size of at least twelve | A cash price near the main product's image, and its computed font size | Only installments, no cash price: `failed`, `major`. Under 12 CSS pixels: `failed`, since it is under twelve in pixels and in points. From 12 pixels up to, but not including, 16: `review`, since the law names no unit and 12 points are 16 pixels |
| Lei 10.962/2004, art. 5º-A, added by Lei 13.455/2017 | Discounts for the payment term or method, such as Pix or boleto, informed in a visible place and format | Whether a payment-method discount is visible, not only inside a tooltip or a closed tab | Hidden: `review` |
| CDC (Lei 8.078/1990), art. 52 | When credit is offered: the price in reais, the late-payment interest and the effective annual rate, the number and frequency of installments, and the total with and without financing, informed beforehand | An installment offer with interest ("com juros") and whether the rate and the total appear near it | Missing: `review`, since the store may inform them at checkout, which runs never reach |
| CDC, art. 31 | Correct, clear, precise and prominent information in Portuguese on characteristics, price, warranty and origin, among others | The language of the price, description and warranty text | Key product information only in another language: `review` |

## On every page of the store

| Rule | What it requires | What a run checks | Result |
|---|---|---|---|
| Decreto 7.962/2013, art. 2º, I and II | In a prominent, easy-to-see place: the business name with its CNPJ, or a CPF for an individual seller, and the physical and electronic address | A business name, a CNPJ pattern and an address, usually in the footer | Missing on the page: `review`, naming what is missing |
| Decreto 7.962/2013, art. 4º, V | An adequate and effective electronic service channel for information, questions, complaints and cancellation | A contact or service link, a chat, or an e-mail address | None found: `review` |
| Decreto 7.962/2013, art. 5º, with CDC art. 49 | Clear, prominent means to withdraw from a purchase, which the CDC allows within seven days of the contract or of receipt when the sale happens outside a store | A link to an exchange, return or withdrawal policy, such as "trocas e devoluções" or "arrependimento" | None found: `review` |

Severity is `minor` unless the table says otherwise.

## Privacy

A CNPJ identifies a company, but an individual seller may show a CPF, which is personal data under the LGPD. Report whether the identifier is present, never the number.

## Sources

- [Lei 10.962/2004](https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l10.962.htm), price display.
- [Decreto 7.962/2013](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2013/decreto/d7962.htm), e-commerce.
- [Código de Defesa do Consumidor, Lei 8.078/1990](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm).
