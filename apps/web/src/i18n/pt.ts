/** As palavras do aplicativo em português do Brasil (ADR-0044). O inglês segue esta mesma forma. */
const many = (n: number, one: string, more: string) => `${String(n)} ${n === 1 ? one : more}`;

export const pt = {
  meta: {
    title: 'Agentic Site Validator: que nota a sua página tiraria?',
    description:
      'Cole o endereço de uma página e receba duas notas, uma para o design e outra para a parte técnica, com o porquê de cada uma e o que corrigir primeiro.',
    live: (site: string) => `Avaliando ${site}`,
    report: (site: string) => `Boletim de ${site}`,
  },
  bar: {
    skip: 'Ir para o conteúdo',
    evaluate: 'Avaliar um site',
    /** The other language, in its own words. */
    otherName: 'English',
    otherLabel: 'Switch to English',
  },
  footer: {
    by: 'Criado por',
    about: 'Agentic Site Validator, software livre sob a licença Apache 2.0. Tudo roda no seu computador.',
  },
  /** What each specialist is called, what it looks at, and what it is doing during a run. */
  agents: {
    visual: {
      name: 'Visual e design',
      looks:
        'Olha a página como quem visita: o que aparece quebrado e o quanto ela é clara, agradável e atual.',
      now: 'Olhando a página no computador e no celular',
    },
    responsive: {
      name: 'Celular e outras telas',
      looks: 'Abre a página em oito telas e confere se tudo cabe, se lê e se toca com facilidade.',
      now: 'Abrindo a página nas oito telas',
    },
    dom: {
      name: 'Acessibilidade e estrutura',
      looks:
        'Confere se pessoas com deficiência, buscadores e testes automáticos conseguem entender a página.',
      now: 'Lendo a estrutura da página',
    },
    console: {
      name: 'Erros do código',
      looks: 'Escuta os erros que o código do site registra enquanto a página abre e é usada.',
      now: 'Escutando os erros do código',
    },
    network: {
      name: 'Rede, segurança e privacidade',
      looks:
        'Acompanha cada arquivo que a página pede, as proteções que ela liga e o que faz antes de alguém aceitar os cookies.',
      now: 'Acompanhando os arquivos que a página pede',
    },
    performance: {
      name: 'Velocidade',
      looks:
        'Mede quanto a página demora para aparecer e para responder, com o Lighthouse, o medidor do Google.',
      now: 'Medindo a velocidade',
    },
  },
  status: {
    passed: 'Aprovado',
    failed: 'Reprovado',
    review: 'Conferir',
    inconclusive: 'Não avaliado',
    'not-applicable': 'Não se aplica',
  },
  severity: { critical: 'Falha crítica', major: 'Falha grave', minor: 'Falha média', info: 'Sugestão' },
  facets: {
    simplicity: {
      name: 'Clareza',
      good: 'a clareza',
      means: 'Dá para entender a página de relance: ela é organizada, tem espaço e uma ordem de leitura.',
    },
    variety: {
      name: 'Variedade',
      good: 'a variedade',
      means: 'A página tem vida: algo se destaca, há uma boa imagem e um próximo passo a dar.',
    },
    color: {
      name: 'Cores',
      good: 'as cores',
      means: 'As cores têm função, combinam entre si e deixam o texto legível.',
    },
    craft: {
      name: 'Capricho',
      good: 'o capricho',
      means: 'Os detalhes parecem cuidados e atuais: letras, botões, imagens e a montagem da página.',
    },
  },
  /** ISO/IEC 25010 in plain words, and the name the standard gives it. */
  characteristics: {
    'functional suitability': {
      name: 'Faz o que promete',
      iso: 'Adequação funcional',
      good: 'o funcionamento do conteúdo',
    },
    'performance efficiency': { name: 'É rápido', iso: 'Eficiência de desempenho', good: 'a velocidade' },
    compatibility: {
      name: 'Conversa bem com outros sistemas',
      iso: 'Compatibilidade',
      good: 'a compatibilidade',
    },
    'interaction capability': {
      name: 'É fácil e acessível de usar',
      iso: 'Capacidade de interação',
      good: 'a facilidade de uso',
    },
    reliability: { name: 'Funciona sem falhas', iso: 'Confiabilidade', good: 'a confiabilidade' },
    security: { name: 'Protege quem visita', iso: 'Segurança', good: 'a segurança' },
    maintainability: {
      name: 'É fácil de testar e manter',
      iso: 'Manutenibilidade',
      good: 'a organização do código',
    },
    flexibility: { name: 'Se adapta a cada tela', iso: 'Flexibilidade', good: 'a adaptação às telas' },
    safety: { name: 'Não causa dano a pessoas', iso: 'Segurança física', good: 'a segurança física' },
  },
  ratings: {
    meets: 'Atende',
    'partly-meets': 'Atende em parte',
    'does-not-meet': 'Não atende',
    'not-assessed': 'Não avaliado',
  },
  roles: {
    design: 'Design',
    development: 'Desenvolvimento',
    content: 'Conteúdo',
    infrastructure: 'Servidor e hospedagem',
  },
  /** The names of the devices that change with the language. */
  screen: (inches: number) => `Monitor de ${String(inches)}″`,
  /** The devices Lighthouse stands in for, on its own lab network. */
  simulated: {
    mobile: 'celular simulado, com internet lenta',
    desktop: 'computador simulado',
  },
  sourceKinds: {
    standard: 'Normas e padrões internacionais',
    public: 'Órgãos públicos',
    research: 'Pesquisa acadêmica',
    market: 'Referências do mercado',
  },
  units: {
    letters: 'letras',
    outOf: (score: string) => `${score} de 100`,
    upTo: (value: string) => `até ${value}`,
    atLeast: (value: string) => `a partir de ${value}`,
    none: 'nenhum',
    /** After a number of points: Portuguese counts anything under two in the singular. */
    points: (n: number): string => (n < 2 ? 'ponto' : 'pontos'),
    dollars: (amount: string) => `US$ ${amount}`,
  },

  home: {
    title: 'Que nota a sua página tiraria?',
    lead: (criteria: number) =>
      `Cole o endereço. Seis especialistas abrem a página em oito telas, conferem ${String(criteria)} critérios e devolvem um boletim: uma nota para o design, outra para a parte técnica, o porquê de cada uma e o que corrigir primeiro.`,
    field: 'Endereço da página',
    placeholder: 'https://www.seusite.com.br',
    submit: 'Avaliar esta página',
    busy: 'Começando…',
    empty: 'Digite o endereço da página que você quer avaliar.',
    incomplete: 'Esse endereço não parece completo. Um exemplo: www.seusite.com.br.',
    refused: 'A avaliação não começou, porque o servidor recusou o pedido.',
    offline:
      'A ferramenta não respondeu. Veja se ela ainda está aberta no terminal em que você rodou npm start.',
    reassurance:
      'A nota vale para a página exata deste endereço, e não para o site inteiro. É grátis, roda no seu computador e só olha: não envia formulários, não entra em contas e não compra nada.',
    options: {
      title: 'Mais opções',
      loadTest:
        'Testar também o fôlego do servidor, com até 50 conexões por cerca de um minuto. Só funciona em um site que você provar que controla, e a ferramenta pergunta antes de começar.',
      createToken: 'Criar um código de posse',
      newToken: 'Criar outro código',
      publish: {
        before: 'Publique um arquivo em ',
        after: ' com o código dentro e comece a avaliação. O código vale por 24 horas.',
      },
      local: 'Aceitar endereços locais, de um site neste computador ou nesta rede.',
      claude:
        'Pedir ao Claude que explique os problemas deste site. Os problemas encontrados e trechos de texto da página, com dados pessoais cobertos, vão para a API da Anthropic, e a conta configurada neste servidor paga pelo uso. As notas não mudam.',
      designReview:
        'Pedir também a opinião do Claude como designer. As imagens da página, com os campos cobertos, vão para a API da Anthropic, por cerca de US$ 0,10 a 0,25 por site. A opinião vale metade da nota de design.',
    },
    trust: {
      text: 'A avaliação se apoia em normas e pesquisas: ISO/IEC 25010, WCAG 2.2, ABNT NBR 17225, ISTQB, OWASP e VisAWI.',
      link: 'Ver em que a nota se baseia',
    },
    active: {
      title: (site: string) => `Há uma avaliação em andamento: ${site}`,
      detail: 'É uma por vez, porque cada avaliação usa o computador inteiro.',
      follow: 'Acompanhar',
    },
    example: {
      label: 'Ilustração com uma padaria fictícia',
      description:
        'Exemplo de correção: na página de uma padaria fictícia, a caneta vermelha circula uma imagem que não carrega, um texto claro demais e um botão pequeno. A página tira D no design e B na parte técnica.',
      shop: 'Padaria da Esquina',
      menu: ['Pães', 'Bolos', 'Encomendas'],
      products: ['Pão francês', 'Bolo de fubá', 'Croissant'],
      headline: 'Pão quente às seis da manhã',
      text: 'Faça sua encomenda até as 18h e retire no dia seguinte.',
      button: 'Encomendar',
      notes: [
        { text: 'Imagem que não carrega', cost: '−11 na técnica' },
        { text: 'Texto claro demais para ler', cost: '−8 no design' },
        { text: 'Botão pequeno para o dedo', cost: '−20 no design e −4 na técnica' },
      ],
      more: 'O boletim explica cada item em texto: o que acontece com quem visita e como corrigir.',
    },
    reports: {
      title: 'Seus boletins',
      note: 'Ficam só neste computador e são apagados na data indicada.',
      technical: 'Técnica',
      design: 'Design',
      kept: (evaluated: string, until: string) => `Avaliada em ${evaluated}. Guardado até ${until}.`,
      noGrade: 'Sem nota',
      ended: {
        completed: 'Concluída',
        blocked: 'O site recusou a visita',
        failed: 'Parou por um erro',
        cancelled: 'Cancelada',
      },
      older: (n: number) => (n === 1 ? 'Ver mais um boletim' : `Ver mais ${String(n)} boletins`),
      delete: 'Excluir',
      confirmDelete: 'Confirmar exclusão',
      /** For screen readers: which report each button acts on. */
      deleteOne: (site: string) => `Excluir o boletim de ${site}`,
      confirmOne: (site: string) => `Confirmar exclusão do boletim de ${site}`,
      deleteAll: 'Excluir todos os boletins',
      confirmAll: (n: number) => `Excluir ${many(n, 'boletim', 'boletins')}`,
      keep: 'Manter',
      errorTitle: 'Seus boletins não carregaram',
      retry: 'Tentar de novo',
    },
    scope: {
      title: 'Cada página merece a própria nota',
      lead: 'O boletim é da página exata que você colar. Ele não percorre as outras páginas nem testa o sistema por trás delas.',
      caption: 'Exemplo: você colou o endereço da página de compra',
      pages: [
        { address: 'seusite.com.br', note: 'Fica para outro boletim' },
        { address: 'seusite.com.br/produtos', note: 'Fica para outro boletim' },
        { address: 'seusite.com.br/comprar', note: 'É esta que recebe a nota' },
      ],
      close:
        'Sua página inicial pode brilhar e a de compra, espantar cliente. Comece pela que mais importa hoje. Depois cole a próxima: cada endereço rende um boletim novo.',
    },
    receive: {
      title: 'Um boletim que você entende, com a prova de cada ponto',
      lead: 'Testes de site costumam devolver uma lista de códigos. O boletim traduz cada um para o que acontece com quem visita.',
      usual: 'Um teste comum diz',
      usualText:
        '[serious] button-name: Buttons must have discernible text\n  .header > button.icon:nth-child(3)',
      ours: 'O boletim diz',
      parts: [
        { title: 'O que acontece', text: 'O efeito em quem visita, sem jargão.' },
        { title: 'Como corrigir', text: 'O próximo passo, e quem costuma dar esse passo.' },
        {
          title: 'Quanto a nota ganha',
          text: 'Os pontos que cada correção devolve, para você escolher a ordem.',
        },
        {
          title: 'Em que se baseia',
          text: 'A norma, a pesquisa ou a prática que sustenta o critério, com o link.',
        },
        { title: 'Medalhas', text: 'Uma para cada conquista da página, e o que falta para a próxima.' },
        { title: 'A prova', text: 'O elemento, o pedido ou o erro exato, para quem for consertar.' },
      ],
    },
    why: {
      title: 'O que uma página ruim custa',
      lead: 'Cada frase abaixo tem uma fonte, e você pode conferir.',
      facts: [
        {
          text: 'As pessoas decidem se acham uma página bonita em 50 milésimos de segundo.',
          source: 'Lindgaard e colegas, Behaviour & Information Technology, 2006',
          url: 'https://tandfonline.com/doi/abs/10.1080/01449290500330448',
        },
        {
          text: 'Quando o conteúdo principal passou a aparecer 31% mais rápido, a Vodafone vendeu 8% mais.',
          source: 'Estudo de caso da Vodafone, web.dev',
          url: 'https://web.dev/case-studies/vodafone',
        },
        {
          text: 'Entre o milhão de sites mais visitados do mundo, 96 de cada 100 têm falhas de acessibilidade na página inicial que um teste automático encontra.',
          source: 'WebAIM Million, 2026',
          url: 'https://webaim.org/projects/million/',
        },
        {
          text: 'No Brasil, sites de empresas e do governo são obrigados por lei a ser acessíveis.',
          source: 'Lei Brasileira de Inclusão, artigo 63',
          url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
        },
      ],
    },
    how: {
      title: 'Do endereço ao boletim, em poucos minutos',
      steps: [
        {
          title: 'Você cola o endereço',
          text: 'Qualquer página pública serve: a sua, a de um cliente ou a de um concorrente.',
        },
        {
          title: 'Um coordenador faz a primeira visita',
          text: 'Ele descobre se é uma loja, uma notícia, um formulário ou um sistema, e monta o plano da avaliação.',
        },
        {
          title: 'Seis especialistas avaliam',
          text: 'Cada um cuida de um lado da página, em até oito telas, e guarda a prova do que encontra.',
        },
        {
          title: 'Um juiz fecha as notas',
          text: 'As regras são fixas: as mesmas falhas dão sempre a mesma nota.',
        },
      ],
      screens: 'As oito telas, em escala',
    },
    who: {
      title: 'Seis especialistas olham o que uma pessoa sozinha não vê',
      lead: (criteria: number) =>
        `Juntos, eles conferem ${String(criteria)} critérios. Nem todos valem para toda página: uma sem busca, por exemplo, não é cobrada por ela.`,
      criteria: (n: number) => many(n, 'critério', 'critérios'),
    },
    basis: {
      title: 'Nenhuma nota sai de um palpite',
      lead: 'Os critérios se organizam pela ISO/IEC 25010, a norma internacional de qualidade de software. A avaliação segue as etapas da ISO/IEC 25040 e usa as técnicas de teste do ISTQB. Cada critério diz de onde veio.',
      groups: {
        standard: 'ISO/IEC 25010 e 25040, WCAG 2.2 (a base da ABNT NBR 17225), padrões do W3C e da IETF.',
        public: 'O guia de cookies da ANPD e os manuais de design dos governos britânico e americano.',
        research:
          'O VisAWI, que mede a beleza percebida de sites, e estudos sobre primeira impressão e excesso visual.',
        market:
          'Core Web Vitals e Lighthouse, do Google; OWASP, em segurança; Nielsen Norman Group, em usabilidade.',
      },
      mpsTitle: 'E o MPS.BR?',
      mps: 'O MPS.BR e o MPT.Br avaliam como uma empresa trabalha, e não uma página. Por isso, nenhum site pode ser “certificado MPS.BR”. O que o boletim oferece é evidência para as práticas de teste que esses modelos pedem.',
    },
    faq: {
      title: 'Perguntas de quem vai usar pela primeira vez',
      items: [
        {
          question: 'É grátis mesmo?',
          answer:
            'Sim. A ferramenta é livre e roda no seu computador. Só as opções com o Claude têm custo: elas vêm desligadas e usam a conta da Anthropic de quem instalou.',
        },
        {
          question: 'A nota vale para o site inteiro?',
          answer:
            'Não. Ela vale para a página do endereço que você colou, como ela abre para quem não entrou em nenhuma conta. Para conhecer as outras, avalie uma de cada vez. Comece pela página inicial e por aquela em que o cliente decide.',
        },
        {
          question: 'Os dados do meu site vão para algum lugar?',
          answer:
            'Não, se você não marcar as opções do Claude. A página é aberta a partir do seu computador, e o boletim, só em texto, fica nele até a data em que é apagado.',
        },
        {
          question: 'Posso avaliar um site que não é meu?',
          answer:
            'Pode. A avaliação faz o que um visitante faz: abre a página, rola, abre menus e abas. Ela não envia formulários, e o teste de fôlego só roda em um site que você provar que controla.',
        },
        {
          question: 'Quanto tempo demora?',
          answer: 'Em geral, de um a cinco minutos, conforme o tamanho da página. Você acompanha cada etapa.',
        },
        {
          question: 'Nota de design não é questão de gosto?',
          answer:
            'Em parte, é. Por isso ela mede 21 sinais que pesquisas e manuais ligam a um bom visual, como excesso de informação, contraste e tamanho das letras. Ela aponta bem o que melhorar, mas não substitui a opinião do seu público.',
        },
        {
          question: 'Preciso saber programar?',
          answer:
            'Para ler, não. Cada problema diz o que acontece e quem costuma resolver. Os detalhes técnicos ficam guardados para você mandar a quem cuida do site.',
        },
        {
          question: 'O boletim certifica o meu site?',
          answer:
            'Não. Ele mostra o que a página atende e o que não atende nos critérios que confere. Uma certificação exige uma organização credenciada e avaliação feita por pessoas.',
        },
      ],
    },
    last: { title: 'Descubra a nota da sua página', button: 'Colar o endereço' },
  },

  live: {
    title: (site: string) => `Avaliando ${site}`,
    starting: 'Começando a avaliação',
    lead: 'A avaliação continua mesmo se você sair desta página. O boletim abre assim que ela terminar.',
    elapsed: (time: string) => `Tempo: ${time}`,
    cancel: 'Cancelar avaliação',
    stagesLabel: 'Etapas da avaliação',
    stages: {
      intake: 'Conferir o endereço',
      recon: 'Fazer a primeira visita',
      plan: 'Montar o plano',
      specialists: 'Avaliar a página',
      report: 'Fechar as notas',
    },
    states: { done: 'Feito', running: 'Agora', waiting: 'Na fila', failed: 'Parou' },
    specialists: 'Quem está avaliando',
    noSpecialists: 'Os especialistas aparecem aqui quando o plano fica pronto.',
    queued: 'Na fila',
    alone: 'Espera os outros terminarem, para medir sem interferência',
    retrying: 'Tentando de novo',
    finished: 'Terminou',
    unfinished: 'Não conseguiu terminar',
    checked: (n: number) => many(n, 'verificação', 'verificações'),
    problems: (n: number) => (n === 0 ? 'nenhum problema' : many(n, 'problema', 'problemas')),
    found: 'O que já apareceu',
    nothingFound: 'Nenhum problema até agora.',
    end: {
      completed: 'Avaliação concluída. Abrindo o boletim.',
      blocked: 'O site recusou a visita. Abrindo o que deu para registrar.',
      cancelled: 'Avaliação cancelada. Abrindo o que deu para registrar.',
      failed: 'A avaliação parou antes do fim. Abrindo o que deu para registrar.',
    },
    open: 'Abrir o boletim',
    errorTitle: 'A avaliação parou por um erro',
    noReason: 'O servidor não disse o motivo.',
    back: 'Voltar ao início',
    lostTitle: 'Esta página perdeu contato com a avaliação',
    lost: 'O servidor parou de responder ou foi reiniciado. Se a avaliação terminou, o boletim está guardado.',
    seeReports: 'Ver seus boletins',
    load: {
      title: (site: string) => `Começar o teste de fôlego em ${site}?`,
      detail: (steps: string, each: string, most: string) =>
        `São ${steps} conexões por vez, ${each} em cada etapa, ${most} no máximo. Ele só pede a página e para antes se os erros passarem de 5% ou se as respostas ficarem cinco vezes mais lentas.`,
      accept: 'Começar o teste',
      skip: 'Pular',
    },
  },

  report: {
    loading: 'Abrindo o boletim',
    missingTitle: 'Este boletim não está mais aqui',
    missing: 'Ele foi excluído, por você ou pelo prazo de guarda, ou a avaliação não terminou.',
    errorTitle: 'O boletim não abriu',
    again: 'Avaliar de novo',
    save: 'Baixar o boletim',
    saveAs: {
      title: 'Em qual formato você quer baixar?',
      pdf: {
        name: 'PDF',
        about:
          'Para imprimir, anexar ou mandar por mensagem. As explicações vão todas abertas; os detalhes técnicos ficam só no HTML.',
      },
      html: {
        name: 'HTML',
        about: 'Para ler no navegador, mesmo sem internet. Os detalhes técnicos abrem com um clique.',
      },
      busy: 'Montando o PDF…',
      failed: 'O PDF não ficou pronto. Tente de novo ou baixe em HTML.',
      cancel: 'Cancelar',
    },
    /** Printed at the end, where nothing opens. */
    onPaper:
      'Os detalhes técnicos, com a prova de cada falha, a lista de critérios e as fontes, estão na versão HTML deste boletim.',
    page: (n: string, total: string) => `Página ${n} de ${total}`,
    fileName: (site: string, day: string, format: string) => `boletim-${site}-${day}.${format}`,
    technical: 'Nota técnica',
    design: 'Nota de design',
    noGrade: 'Sem nota',
    grade: (grade: string, score: string) => `${grade}, ${score} de 100`,
    run: (when: string, criteria: number, screens: number, took: string) =>
      criteria === 0
        ? `Avaliação de ${when}, em ${took}.`
        : `Avaliação de ${when}: ${many(criteria, 'critério', 'critérios')} em ${many(screens, 'tela', 'telas')}, em ${took}.`,
    technicalMeaning: {
      A: 'Funciona muito bem: quase nada atrapalha quem visita.',
      B: 'Funciona bem, com alguns pontos a acertar.',
      C: 'Funciona, mas quem visita percebe as falhas.',
      D: 'Tem falhas que atrapalham boa parte de quem visita.',
      F: 'Tem falhas sérias, que afastam ou impedem parte de quem visita.',
      none: 'Pouco pôde ser conferido para dar uma nota.',
    },
    designMeaning: {
      A: 'Visual atual e bem cuidado.',
      B: 'Bom visual, com detalhes a polir.',
      C: 'Visual correto, mas que não ajuda tanto quanto poderia.',
      D: 'Visual fraco, com vários sinais de descuido ou de idade.',
      F: 'Visual datado ou descuidado, que se nota no primeiro olhar.',
      none: 'A página não deixou medir o bastante para dar uma nota.',
      notYet: 'A versão que fez este boletim ainda não avaliava o design.',
    },
    ended: {
      completed: 'A avaliação terminou sem uma nota.',
      blocked: 'O site recusou a visita, e por isso não há nota.',
      cancelled: 'A avaliação foi cancelada antes do fim.',
      failed: 'A avaliação parou antes do fim.',
    },
    /** What ended a run without a grade, and what to do about it. */
    causes: {
      notFound: 'O endereço não foi encontrado. Confira se ele está escrito certo e se o site está no ar.',
      private:
        'O endereço é de uma rede interna, e não de um site público. Para avaliar um site neste computador, inicie a ferramenta com ASV_ALLOW_LOCAL=1.',
      invalid: 'O endereço está incompleto ou não é de uma página. Um exemplo: www.seusite.com.br.',
      slow: 'O site demorou demais para responder. Tente de novo daqui a pouco.',
      robots:
        'O site mostrou uma verificação contra robôs no lugar da página, e a ferramenta não tenta passar por ela. Se o site é seu, libere o acesso durante a avaliação.',
      login: 'A página pede uma conta para entrar, e a ferramenta só avalia o que qualquer visitante vê.',
      region: 'O site não atende visitas desta região, ou não pode mostrar a página por razões legais.',
      denied:
        'O site negou o acesso, talvez por um firewall. Se o site é seu, libere o acesso durante a avaliação.',
      busy: 'O site disse que está recebendo pedidos demais. Espere alguns minutos e tente de novo.',
      unreachable: 'O site não abriu. Confira se ele está no ar e tente de novo.',
      cancelled: 'O que já tinha sido conferido está abaixo.',
      other: 'O motivo está abaixo, em inglês, para quem cuida da ferramenta.',
    },
    index: 'Neste boletim',
    /** A grade then and now, or now and after some fixes. */
    moved: (grade: string, from: string, to: string) =>
      from === to ? `${grade.toLowerCase()} igual (${to})` : `${grade.toLowerCase()} de ${from} para ${to}`,
    /** The letter on the cover, when Claude did not write one. */
    medals: {
      title: 'Suas medalhas',
      see: 'Ver as medalhas',
      count: (won: number, all: number) =>
        won === 0
          ? `Nenhuma das ${String(all)} medalhas ainda. Cada correção deixa uma mais perto.`
          : `A página conquistou ${String(won)} de ${String(all)} medalhas.`,
      tiers: { gold: 'ouro', silver: 'prata', bronze: 'bronze' },
      earned: 'Conquistada.',
      locked: 'A conquistar.',
      next: (points: number, tier: string) =>
        points === 1
          ? `Falta 1 ponto para a de ${tier}.`
          : `Faltam ${String(points)} pontos para a de ${tier}.`,
      problems: (n: number) =>
        n === 1 ? 'Falta resolver 1 problema.' : `Falta resolver ${String(n)} problemas.`,
      unknown: 'Não deu para avaliar o que ela premia.',
      each: {
        design: { name: 'Design', won: 'O visual agrada.' },
        technical: { name: 'Técnica', won: 'A página funciona bem.' },
        visual: { name: 'Tudo no lugar', won: 'Nada quebrado apareceu na página.' },
        responsive: { name: 'Cabe em toda tela', won: 'Passou em todas as telas avaliadas.' },
        dom: { name: 'Aberta a todos', won: 'Estrutura e acessibilidade sem problemas nos testes.' },
        console: { name: 'Código limpo', won: 'Nenhum erro de código apareceu.' },
        network: { name: 'Rede em ordem', won: 'Pedidos, proteções e privacidade sem problemas nos testes.' },
        performance: { name: 'Veloz', won: 'Carregou e respondeu dentro do esperado.' },
        progress: {
          name: 'Evolução',
          won: 'Uma nota subiu e nenhuma caiu desde a última avaliação.',
          how: 'Corrija um problema e avalie de novo: uma nota precisa subir sem a outra cair.',
        },
      },
    },
    summary: {
      worst: {
        design: (problem: string) => `No design, o que mais pesa: ${problem}.`,
        technical: (problem: string) => `Na parte técnica, o que mais pesa: ${problem}.`,
      },
      clean: 'Nenhum critério tirou pontos.',
      good: (list: string) => `O que já está bom: ${list}.`,
      path: (n: number, grades: string) =>
        `Com ${n === 1 ? 'a primeira correção' : `as ${String(n)} primeiras correções`}: ${grades}.`,
      start: 'Ver por onde começar',
      byClaude:
        'Texto escrito pelo Claude a partir dos resultados. As notas são calculadas por regras fixas.',
      citations: 'Ver os resultados citados',
    },
    warnings: {
      missing: (areas: string, one: boolean) =>
        one
          ? `Faltou avaliar uma área: ${areas}. A nota técnica não conta com ela.`
          : `Faltou avaliar algumas áreas: ${areas}. A nota técnica não conta com elas.`,
      heldAgents: 'Por isso, a nota técnica não passa de B.',
      coverage: (done: string, all: string) =>
        `Só ${done} de ${all} verificações chegaram a um resultado. Leia a nota técnica com cautela.`,
      heldCoverage: 'Por isso, ela não passa de B.',
      withheld: 'Por isso, não há nota técnica.',
      again: 'Avaliar de novo costuma resolver.',
      regraded: (old: string) =>
        `Este boletim é de uma versão anterior, que deu ${old}. A nota de agora segue as regras atuais, em que toda falha tira pontos.`,
    },
    since: (when: string, grades: string) => `Desde a avaliação de ${when}: ${grades}.`,
    priorities: {
      title: 'Comece por aqui',
      lead: 'O que mais tira pontos, na ordem em que vale a pena corrigir. Na margem, a nota depois de cada correção.',
      from: (before: string, after: string) => `de ${before} para ${after}`,
      total: (n: number, grades: string) =>
        `Com ${n === 1 ? 'esta correção' : `estas ${String(n)} correções`}: ${grades}.`,
      none: 'Nada tirou pontos nesta página. As sugestões mais abaixo ainda podem melhorá-la.',
      next: 'Não é você quem corrige? Baixe o boletim e mande para quem cuida do site: ele abre sem internet e traz a prova de cada falha. Depois, avalie de novo para ver quanto cada nota mudou.',
    },
    /** How a criterion is explained, wherever it shows. */
    explained: {
      fix: 'Como corrigir',
      here: 'Neste site',
      byClaude: 'explicado pelo Claude',
      examples: (n: number, texts: string) => `${n === 1 ? 'Um exemplo' : 'Exemplos'} na página: ${texts}.`,
      quote: (text: string) => `“${text}”`,
      /** How many times, and the screens it showed on: all of them, some by name, or none to name. */
      showed: (times: number, everywhere: boolean, screens: string) => {
        const count = times > 1 ? ` ${String(times)} vezes` : times === 1 && !everywhere ? ' uma vez' : '';
        const where = everywhere ? ' em todas as telas avaliadas' : screens && ` em ${screens}`;
        return `Apareceu${count}${count && where ? ',' : ''}${where}.`;
      },
      everywhere: 'todas as telas avaliadas',
      measured: (label: string, value: string, limit: string) => `${label}: ${value}; o esperado é ${limit}.`,
      computer: 'no computador',
      phone: 'no celular',
      ideal: (value: string) => `ideal: ${value}`,
      basis: 'Base',
      ownRule: 'o que a própria página promete',
      practice: 'boa prática adotada pela ferramenta',
      who: (role: string) => `Quem costuma resolver: ${role}.`,
      proof: 'Detalhes técnicos',
      proofNote: 'Em inglês, para quem vai corrigir.',
      sameCause: (problem: string) => `Tem a mesma causa de “${problem}”, e os pontos foram contados lá.`,
      likely: 'Apareceu, mas não se repetiu quando conferimos de novo.',
    },
    designPart: {
      title: 'O design',
      lead: 'Pesquisas mostram que as pessoas julgam o visual de um site por quatro aspectos. Veja como a página se sai em cada um.',
      compared: (tens: number, sites: number) =>
        `${
          tens === 0
            ? 'Pelas medidas, a página fica entre as 10% com menor nota'
            : tens === 9
              ? 'Pelas medidas, a página fica entre as 10% com maior nota'
              : `Pelas medidas, a página fica à frente de ${String(tens)} em cada 10`
        }, na comparação com as páginas iniciais de ${String(sites)} sites muito acessados no Brasil.`,
      kept: 'Nenhum ponto perdido',
      good: (list: string) => `Já está bom: ${list}.`,
      small: 'Nada aqui pede correção: os pontos vêm de pequenas distâncias do ideal.',
      noScore: 'A página não deixou medir o design.',
      review: 'O olhar de um designer',
      reviewNote: (model: string) =>
        `Opinião escrita pelo Claude (${model}), que olhou a página. Ela vale metade da nota de design; as medidas valem a outra metade.`,
      strengths: 'O que funciona',
      improve: 'O que mudar',
      where: 'Onde',
      reviewed: (score: string) => `Claude: ${score} de 100`,
      noReview: 'A opinião do Claude foi pedida, mas não veio. A nota usa só as medidas.',
    },
    technicalPart: {
      title: 'A parte técnica',
      lead: (all: number, passed: number, failed: number, review: number) =>
        `De ${many(all, 'critério que vale', 'critérios que valem')} para esta página, ${many(passed, 'passou', 'passaram')}, ${many(failed, 'falhou', 'falharam')} e ${many(review, 'pede', 'pedem')} que uma pessoa confira.`,
      subjects: {
        title: 'Em cada matéria',
        count: (passed: number, all: number) => `${String(passed)} de ${many(all, 'critério', 'critérios')}`,
        basis: 'As matérias são as características de qualidade da norma ISO/IEC 25010.',
        outside: (list: string) => `Fora do alcance de um teste automático: ${list}.`,
      },
      screens: {
        title: 'Em cada tela',
        lead: (n: number) =>
          `A mesma página, aberta em ${many(n, 'tela', 'telas')}. Contam aqui os critérios que dependem da tela, como texto cortado, letra miúda e rolagem para o lado.`,
        group: (screens: string, n: number) =>
          `${screens}: ${n === 0 ? 'nenhum problema' : many(n, 'problema', 'problemas')}.`,
        same: (n: number) =>
          n === 0
            ? 'Nenhuma delas mostrou problema.'
            : `O resultado foi o mesmo em todas: ${many(n, 'problema', 'problemas')}.`,
        missed: (screens: string) => `${screens}: a página não abriu, e por isso não há resultado.`,
        matrix: 'Ver o que apareceu em cada tela',
        problem: 'Problema',
        none: 'Nenhuma tela chegou a ser avaliada.',
      },
      failed: 'O que falhou',
      failedLead: 'As falhas confirmadas, com o que acontece e como corrigir.',
      toCheck: 'Vale conferir',
      toCheckLead:
        'São sinais de problema que só uma pessoa pode confirmar. Por isso, tiram menos pontos que uma falha.',
      free: 'Sugestões que não tiram pontos',
    },
    method: {
      title: 'Como avaliamos',
      lead: 'Seis agentes especialistas abrem a página como um visitante e conferem cada critério contra uma fonte reconhecida ou, quando nenhuma se aplica, contra o que a própria página promete. O que falha é conferido de novo, sempre que possível, antes de contar.',
      foundationsTitle: 'Em que se baseia',
      foundations: [
        {
          name: 'ISO/IEC 25010:2023',
          url: 'https://www.iso.org/standard/78176.html',
          gives: 'as matérias da parte técnica.',
        },
        {
          name: 'ISO/IEC 25023:2016',
          url: 'https://www.iso.org/standard/35747.html',
          gives: 'a forma de medir, com os aprovados e os avaliados à vista.',
        },
        {
          name: 'ISO/IEC 25040:2024',
          url: 'https://www.iso.org/standard/83467.html',
          gives: 'as cinco etapas da avaliação.',
        },
        {
          name: 'ISTQB CTFL 4.0.1',
          url: 'https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf',
          gives: 'as técnicas de teste e a ordem pelo risco.',
        },
        {
          name: 'ISO/IEC/IEEE 29119-3:2021',
          url: 'https://www.iso.org/standard/79429.html',
          gives: 'o que o registro guarda, para outra pessoa poder conferir.',
        },
        {
          name: 'WCAG 2.2',
          url: 'https://www.w3.org/TR/WCAG22/',
          gives: 'a acessibilidade. É também a base da norma brasileira, a ABNT NBR 17225:2025.',
        },
        {
          name: 'VisAWI',
          url: 'https://aupsy.uni-wuppertal.de/en/instrumente/visawi/',
          gives: 'os quatro aspectos do design, da pesquisa de Moshagen e Thielsch (2010).',
        },
      ],
      mps: 'Segue o MPT.Br ou o MPS.BR? Guarde este boletim como evidência do teste. Ele não certifica a empresa nem o site.',
      purposeTitle: 'O que esta página precisa acertar',
      purpose: (type: string, goal: string, risks: string) =>
        `Tipo de página reconhecido: ${type}. Quem visita quer ${goal}. Por isso, os especialistas olharam primeiro para o que mais atrapalha aqui: ${risks}. O tipo decide a ordem dos testes, e não muda o peso de uma falha.`,
      gradesTitle: 'Como a nota é feita',
      technicalRule: (critical: string, major: string, minor: string) =>
        `Cada nota começa em 100, e todo problema tira uma parte do que resta. Na técnica, uma falha crítica tira ${critical}, uma grave ${major} e uma média ${minor}. O que só uma pessoa pode confirmar tira cerca de um terço disso.`,
      designRule: (major: string, minor: string) =>
        `No design, cada critério compara a medida com o ideal: tira até ${major} se pesa muito, ou até ${minor} se pesa menos.`,
      scale: 'A vai de 90 para cima, B de 80, C de 70, D de 60, e F fica abaixo disso.',
      limitsTitle: 'O que este boletim não diz',
      limits: [
        'Como são as outras páginas do site, ou o sistema por trás delas. Este boletim vale só para a página do endereço acima.',
        'O que pessoas reais sentem ao usar o site. Para isso, observe alguém usando a página.',
        'Como a página se comporta em um aparelho de verdade, em outro momento, em outro lugar ou para quem está dentro de uma conta. As telas daqui são simuladas: chegam perto, mas não são iguais.',
        'Se a página cumpre a lei. Acessibilidade e cookies pedem a conferência de especialistas.',
        'Se o seu público acha o site bonito. A nota de design foi calibrada em 273 sites, 200 deles entre os mais acessados no Brasil. Quem avaliou as imagens foi uma inteligência artificial, corrigida com notas que pessoas deram a outros sites. Em 67 sites populares deixados de fora, a nota errou por 12 pontos, em média.',
      ],
      sourcesTitle: 'As fontes citadas neste boletim',
    },
    record: {
      title: 'Registro técnico',
      lead: 'Tudo o que a avaliação registrou, para quem quiser conferir ou reproduzir. Parte dele está em inglês.',
      checks: 'Todos os critérios',
      criterion: 'Critério',
      result: 'Resultado',
      detail: 'O que foi visto',
      source: 'Fonte',
      stagesTitle: 'As cinco etapas da ISO/IEC 25040',
      stages: {
        establish: (page: string) =>
          `Definir o que avaliar: a página foi reconhecida como ${page}, e os critérios que valem para esse tipo foram escolhidos.`,
        specify: (n: number) =>
          `Definir como medir: ${String(n)} critérios, com regras e limites definidos antes de olhar a página.`,
        design: (agents: number, screens: number) =>
          `Planejar: ${many(agents, 'especialista', 'especialistas')} e ${many(screens, 'tela', 'telas')}, com tempo e limites para não pesar no site.`,
        execute: (results: string, took: string) => `Avaliar: ${results} verificações em ${took}.`,
        conclude: (passed: number, failed: number, review: number, rest: number) =>
          `Concluir: ${many(passed, 'critério aprovado', 'critérios aprovados')}, ${many(failed, 'reprovado', 'reprovados')} e ${String(review)} a conferir. ${rest > 0 ? `${many(rest, 'outro não valia para esta página ou não chegou', 'outros não valiam para esta página ou não chegaram')} a um resultado. ` : ''}Regras fixas transformaram isso nas duas notas.`,
      },
      agentsTitle: 'Quem avaliou o quê',
      agent: 'Especialista',
      criteria: 'Critérios',
      sources: 'Fontes',
      notRun: 'Não avaliou',
      ownRules: 'O que a própria página promete',
      incidents: 'Causas em comum',
      incidentsNote: 'Falhas que têm a mesma prova contam uma vez só.',
      profile: 'O que o coordenador reconheceu e planejou',
      pageType: 'Tipo de página',
      rendering: 'Montagem',
      language: 'Idioma',
      technologies: 'Tecnologias',
      features: 'Recursos',
      notFound: 'nada reconhecido',
      undeclared: 'não declarado',
      timeline: 'Linha do tempo',
      steps: 'Passos de cada especialista',
      stepCount: (n: number) => many(n, 'passo', 'passos'),
      attempts: (n: number) => many(n, 'tentativa', 'tentativas'),
      skills: 'Conhecimento usado',
      environment: 'Ambiente',
      engine: 'Ferramenta',
      browsers: 'Navegadores',
      system: 'Sistema',
      schema: 'Formato do boletim',
      privacy: 'Privacidade',
      textOnly: 'Este boletim é só texto: nenhuma imagem da página fica guardada.',
      nothingCovered: 'Nada que parecesse dado pessoal precisou ser coberto.',
      covered: (kinds: string) => `O que parecia dado pessoal foi coberto: ${kinds}.`,
      /** What was covered; the number comes before it. */
      kinds: {
        email: ['e-mail', 'e-mails'],
        cpf: ['CPF', 'CPFs'],
        cnpj: ['CNPJ', 'CNPJs'],
        phone: ['telefone', 'telefones'],
        card: ['número de cartão', 'números de cartão'],
        ip: ['endereço IP', 'endereços IP'],
        parameter: ['parâmetro de endereço', 'parâmetros de endereço'],
        credential: ['credencial', 'credenciais'],
      },
      claudeOff: 'Nada foi enviado ao Claude.',
      claudeOn:
        'O Claude foi usado: textos com dados pessoais cobertos podem ter sido enviados à API da Anthropic.',
      claudeImages:
        'Imagens da página, com os campos de formulário cobertos, também foram enviadas, porque você pediu a opinião de design.',
      claudeCost: (amount: string) =>
        `Isso custou cerca de ${amount} na conta da Anthropic configurada neste servidor.`,
      deletes: (when: string) =>
        `Em ${when}, a ferramenta apaga o boletim guardado. Um arquivo baixado continua com quem o tem.`,
      exports: 'Outros formatos',
      exportsNote: 'Para guardar, comparar ou ligar a um processo automático.',
      json: 'Dados completos (JSON)',
      junit: 'Resultado para integração contínua (JUnit)',
    },
  },
  /** What visitors come for on each type of page, and what fails them the most (engine/scenarios/test-basis.ts). */
  purposes: {
    store: {
      goal: 'comparar produtos e comprar com confiança',
      risks: 'preço, foto ou botão de compra com defeito, e demora para carregar',
    },
    article: {
      goal: 'ler sem esforço',
      risks: 'letra pequena ou clara demais, e anúncios que empurram ou cobrem o texto',
    },
    app: {
      goal: 'terminar uma tarefa e confiar no resultado',
      risks: 'botões que não respondem, erros que a página esconde e controles que o teclado não alcança',
    },
    docs: {
      goal: 'achar uma resposta rápido',
      risks: 'busca e índice que não levam à resposta, e tabelas que não cabem no celular',
    },
    landing: {
      goal: 'entender a oferta em segundos e dar o próximo passo',
      risks: 'falta de um título claro ou de um botão em destaque, demora e visual descuidado',
    },
    form: {
      goal: 'preencher uma vez só e acertar',
      risks: 'campos sem nome, alvos pequenos para o dedo e dados enviados sem proteção',
    },
    error: {
      goal: 'saber o que houve e achar o caminho de volta',
      risks: 'mensagem que não explica e falta de um link para seguir',
    },
    unknown: {
      goal: 'fazer o que o título e os botões prometem',
      risks: 'conteúdo ou ação principal ausente, coberto ou lento',
    },
  },
  /** What the coordinator recognized the page as. */
  pageTypes: {
    error: 'página de erro',
    unknown: 'página de tipo não identificado',
    store: 'loja',
    article: 'artigo ou notícia',
    app: 'sistema ou aplicativo',
    docs: 'documentação',
    landing: 'página de apresentação',
    form: 'formulário',
  },
};
