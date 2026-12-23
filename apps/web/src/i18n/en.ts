/** The app's words in English. Their shape is the Portuguese one's (ADR-0044). */
import type { Ui } from './types.ts';

const many = (n: number, one: string, more: string) => `${String(n)} ${n === 1 ? one : more}`;

export const en: Ui = {
  meta: {
    title: 'Agentic Site Validator: what grade would your page get?',
    description:
      'Paste the address of a page and get two grades, one for its design and one for how it works, with the reason for each and what to fix first.',
    live: (site) => `Grading ${site}`,
    report: (site) => `Report card of ${site}`,
  },
  bar: {
    skip: 'Skip to content',
    evaluate: 'Grade a site',
    otherName: 'Português',
    otherLabel: 'Mudar para português',
  },
  footer: {
    by: 'Created by',
    about:
      'Agentic Site Validator, free software under the Apache 2.0 license. Everything runs on your computer.',
  },
  agents: {
    visual: {
      name: 'Look and design',
      looks:
        'Looks at the page as a visitor does: what shows broken, and how clear, pleasant and current it is.',
      now: 'Looking at the page on a computer and on a phone',
    },
    responsive: {
      name: 'Phones and other screens',
      looks:
        'Opens the page on eight screens and checks that everything fits, reads well and is easy to tap.',
      now: 'Opening the page on the eight screens',
    },
    dom: {
      name: 'Accessibility and structure',
      looks:
        'Checks that people with disabilities, search engines and automated tests can make sense of the page.',
      now: 'Reading the structure of the page',
    },
    console: {
      name: 'Code errors',
      looks: 'Listens for the errors the site’s code logs while the page opens and is used.',
      now: 'Listening for code errors',
    },
    network: {
      name: 'Network, security and privacy',
      looks:
        'Follows every file the page asks for, the protections it turns on and what it does before anyone accepts cookies.',
      now: 'Following the files the page asks for',
    },
    performance: {
      name: 'Speed',
      looks: 'Measures how long the page takes to show and to respond, with Lighthouse, Google’s meter.',
      now: 'Measuring the speed',
    },
  },
  status: {
    passed: 'Passed',
    failed: 'Failed',
    review: 'To check',
    inconclusive: 'Not evaluated',
    'not-applicable': 'Does not apply',
  },
  severity: {
    critical: 'Critical failure',
    major: 'Serious failure',
    minor: 'Moderate failure',
    info: 'Suggestion',
  },
  facets: {
    simplicity: {
      name: 'Clarity',
      good: 'its clarity',
      means: 'The page makes sense at a glance: it is organized, has room and an order to read in.',
    },
    variety: {
      name: 'Variety',
      good: 'its variety',
      means: 'The page is alive: something stands out, there is a good picture and a next step to take.',
    },
    color: {
      name: 'Color',
      good: 'its colors',
      means: 'Colors have a job, work together and keep the text legible.',
    },
    craft: {
      name: 'Craft',
      good: 'its craft',
      means:
        'Details look cared for and current: letters, buttons, pictures and how the page is put together.',
    },
  },
  characteristics: {
    'functional suitability': {
      name: 'Does what it promises',
      iso: 'Functional suitability',
      good: 'its content',
    },
    'performance efficiency': { name: 'Is fast', iso: 'Performance efficiency', good: 'its speed' },
    compatibility: { name: 'Gets along with other systems', iso: 'Compatibility', good: 'its compatibility' },
    'interaction capability': {
      name: 'Is easy and accessible to use',
      iso: 'Interaction capability',
      good: 'its ease of use',
    },
    reliability: { name: 'Works without failures', iso: 'Reliability', good: 'its reliability' },
    security: { name: 'Protects its visitors', iso: 'Security', good: 'its security' },
    maintainability: {
      name: 'Is easy to test and maintain',
      iso: 'Maintainability',
      good: 'its code structure',
    },
    flexibility: { name: 'Adapts to every screen', iso: 'Flexibility', good: 'how it adapts to screens' },
    safety: { name: 'Harms no one', iso: 'Safety', good: 'its safety' },
  },
  ratings: {
    meets: 'Meets',
    'partly-meets': 'Partly meets',
    'does-not-meet': 'Does not meet',
    'not-assessed': 'Not evaluated',
  },
  roles: {
    design: 'Design',
    development: 'Development',
    content: 'Content',
    infrastructure: 'Server and hosting',
  },
  screen: (inches) => `${String(inches)}″ screen`,
  simulated: {
    mobile: 'a simulated phone on a slow connection',
    desktop: 'a simulated computer',
  },
  sourceKinds: {
    standard: 'International standards',
    public: 'Public bodies',
    research: 'Academic research',
    market: 'Market references',
  },
  units: {
    letters: 'letters',
    outOf: (score) => `${score} of 100`,
    upTo: (value) => `up to ${value}`,
    atLeast: (value) => `${value} or more`,
    none: 'none',
    points: (n) => (n === 1 ? 'point' : 'points'),
    dollars: (amount) => `US$${amount}`,
  },

  home: {
    title: 'What grade would your page get?',
    lead: (criteria) =>
      `Paste its address. Six specialists open the page on eight screens, check ${String(criteria)} criteria and hand you a report card: one grade for the design, one for how it works, the reason for each and what to fix first.`,
    field: 'Page address',
    placeholder: 'https://www.yoursite.com',
    submit: 'Grade this page',
    busy: 'Starting…',
    empty: 'Type the address of the page you want graded.',
    incomplete: 'That address does not look complete. An example: www.yoursite.com.',
    refused: 'The evaluation did not start, because the server refused the request.',
    offline: 'The tool did not answer. See whether it is still open in the terminal where you ran npm start.',
    reassurance:
      'The grade is for the exact page at this address, not for the whole site. It is free, runs on your computer and only looks: it submits no forms, signs in nowhere and buys nothing.',
    options: {
      title: 'More options',
      loadTest:
        'Also test the server’s stamina, with up to 50 connections for about a minute. It only works on a site you prove you control, and the tool asks before it starts.',
      createToken: 'Create an ownership code',
      newToken: 'Create another code',
      publish: {
        before: 'Publish a file at ',
        after: ' that holds the code, then start. The code is valid for 24 hours.',
      },
      local: 'Accept local addresses, of a site on this computer or this network.',
      claude:
        'Ask Claude to explain this site’s problems. The problems found and short texts of the page, with personal data covered, go to the Anthropic API, and the account set up on this server pays for it. The grades do not change.',
      designReview:
        'Also ask Claude for its opinion as a designer. Images of the page, with its fields covered, go to the Anthropic API, at about US$0.10 to 0.25 per site. The opinion is worth half of the design grade.',
    },
    trust: {
      text: 'The evaluation rests on standards and research: ISO/IEC 25010, WCAG 2.2, ABNT NBR 17225, ISTQB, OWASP and VisAWI.',
      link: 'See what the grade is based on',
    },
    active: {
      title: (site) => `A site is being graded: ${site}`,
      detail: 'One at a time, because each evaluation uses the whole computer.',
      follow: 'Follow it',
    },
    example: {
      label: 'Illustration with a made-up bakery',
      description:
        'An example of a correction: on the page of a made-up bakery, the red pen circles an image that does not load, a text too pale to read and a small button. The page gets a D for its design and a B for how it works.',
      shop: 'Corner Bakery',
      menu: ['Bread', 'Cakes', 'Orders'],
      products: ['Sourdough', 'Corn cake', 'Croissant'],
      headline: 'Warm bread at six in the morning',
      text: 'Order by 6 pm and pick it up the next day.',
      button: 'Order now',
      notes: [
        { text: 'An image that does not load', cost: '−11 technical' },
        { text: 'Text too pale to read', cost: '−8 design' },
        { text: 'A button too small for a finger', cost: '−20 design, −4 technical' },
      ],
      more: 'The report card explains each item in text: what happens to a visitor and how to fix it.',
    },
    reports: {
      title: 'Your report cards',
      note: 'They stay on this computer only, and are deleted on the date shown.',
      technical: 'Technical',
      design: 'Design',
      kept: (evaluated, until) => `Graded on ${evaluated}. Kept until ${until}.`,
      noGrade: 'No grade',
      ended: {
        completed: 'Finished',
        blocked: 'The site turned the visit away',
        failed: 'Stopped by an error',
        cancelled: 'Cancelled',
      },
      older: (n) => (n === 1 ? 'See one more report card' : `See ${String(n)} more report cards`),
      delete: 'Delete',
      confirmDelete: 'Confirm deletion',
      deleteOne: (site) => `Delete the report card of ${site}`,
      confirmOne: (site) => `Confirm deletion of the report card of ${site}`,
      deleteAll: 'Delete every report card',
      confirmAll: (n) => `Delete ${many(n, 'report card', 'report cards')}`,
      keep: 'Keep',
      errorTitle: 'Your report cards did not load',
      retry: 'Try again',
    },
    scope: {
      title: 'Every page deserves a grade of its own',
      lead: 'The report card is for the exact page you paste. It does not go through the other pages, nor test the system behind them.',
      caption: 'Example: you pasted the address of the checkout',
      pages: [
        { address: 'yoursite.com', note: 'For another report card' },
        { address: 'yoursite.com/products', note: 'For another report card' },
        { address: 'yoursite.com/checkout', note: 'This one gets the grade' },
      ],
      close:
        'Your home page can shine while the checkout scares customers away. Start with the page that matters most today. Then paste the next one: every address earns a new report card.',
    },
    receive: {
      title: 'A report card you can read, with proof of every point',
      lead: 'Site tests usually hand you a list of codes. The report card turns each one into what happens to a visitor.',
      usual: 'A common test says',
      usualText:
        '[serious] button-name: Buttons must have discernible text\n  .header > button.icon:nth-child(3)',
      ours: 'The report card says',
      parts: [
        { title: 'What happens', text: 'The effect on a visitor, without jargon.' },
        { title: 'How to fix it', text: 'The next step, and who usually takes it.' },
        {
          title: 'What the grade gains',
          text: 'The points each fix gives back, so you can choose the order.',
        },
        {
          title: 'What it is based on',
          text: 'The standard, study or practice behind the criterion, with its link.',
        },
        { title: 'Medals', text: 'One for each thing the page does well, and what the next one takes.' },
        { title: 'The proof', text: 'The exact element, request or error, for whoever will fix it.' },
      ],
    },
    why: {
      title: 'What a poor page costs',
      lead: 'Every sentence below has a source, and you can check it.',
      facts: [
        {
          text: 'People decide whether a page looks good in 50 thousandths of a second.',
          source: 'Lindgaard and colleagues, Behaviour & Information Technology, 2006',
          url: 'https://tandfonline.com/doi/abs/10.1080/01449290500330448',
        },
        {
          text: 'When its main content started to show 31% faster, Vodafone sold 8% more.',
          source: 'Vodafone case study, web.dev',
          url: 'https://web.dev/case-studies/vodafone',
        },
        {
          text: 'Among the world’s million most visited sites, 96 in every 100 have accessibility failures on their home page that an automated test can find.',
          source: 'WebAIM Million, 2026',
          url: 'https://webaim.org/projects/million/',
        },
        {
          text: 'In Brazil, the sites of companies and of the government must be accessible by law.',
          source: 'Brazilian Inclusion Law, article 63 (in Portuguese)',
          url: 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm',
        },
      ],
    },
    how: {
      title: 'From address to report card in a few minutes',
      steps: [
        {
          title: 'You paste the address',
          text: 'Any public page will do: yours, a client’s or a competitor’s.',
        },
        {
          title: 'A coordinator makes the first visit',
          text: 'It works out whether this is a store, an article, a form or an app, and plans the evaluation.',
        },
        {
          title: 'Six specialists evaluate it',
          text: 'Each looks after one side of the page, on up to eight screens, and keeps the proof of what it finds.',
        },
        {
          title: 'A judge settles the grades',
          text: 'The rules are fixed: the same failures always give the same grade.',
        },
      ],
      screens: 'The eight screens, to scale',
    },
    who: {
      title: 'Six specialists see what one person alone would miss',
      lead: (criteria) =>
        `Together, they check ${String(criteria)} criteria. Not all of them apply to every page: one without a search, for instance, is not judged by it.`,
      criteria: (n) => many(n, 'criterion', 'criteria'),
    },
    basis: {
      title: 'No grade comes from a hunch',
      lead: 'The criteria are organized by ISO/IEC 25010, the international standard for software quality, and the evaluation follows the stages of ISO/IEC 25040 with the test techniques of ISTQB. Each criterion says where it comes from.',
      groups: {
        standard: 'ISO/IEC 25010 and 25040, WCAG 2.2, and the standards of the W3C and the IETF.',
        public:
          'The design manuals of the British and American governments, and the cookie guide of Brazil’s data protection authority.',
        research:
          'VisAWI, which measures how beautiful people find a site, and studies on first impressions and visual clutter.',
        market:
          'Google’s Core Web Vitals and Lighthouse; OWASP for security; the Nielsen Norman Group for usability.',
      },
      mpsTitle: 'What about CMMI, TMMi or MPS.BR?',
      mps: 'Those models evaluate how a company works, not a page. So no site can be “CMMI certified”. What the report card offers is evidence for the testing practices these models ask for.',
    },
    faq: {
      title: 'Questions people ask before the first time',
      items: [
        {
          question: 'Is it really free?',
          answer:
            'Yes. The tool is free software and runs on your computer. Only the options with Claude cost anything: they are off by default and use the Anthropic account of whoever installed it.',
        },
        {
          question: 'Does the grade cover the whole site?',
          answer:
            'No. It covers the page at the address you pasted, as it opens for someone who has not signed in. To know the others, grade them one at a time. Start with the home page and the one where customers decide.',
        },
        {
          question: 'Does my site’s data go anywhere?',
          answer:
            'Not if you leave the Claude options off. The page is opened from your computer, and the report card, text only, stays on it until the date it is deleted.',
        },
        {
          question: 'Can I grade a site that is not mine?',
          answer:
            'Yes. It does what a visitor does: it opens the page, scrolls, and opens menus and tabs. It submits no forms, and the stamina test only runs on a site you prove you control.',
        },
        {
          question: 'How long does it take?',
          answer:
            'Usually one to five minutes, depending on the size of the page. You can follow every stage.',
        },
        {
          question: 'Isn’t a design grade a matter of taste?',
          answer:
            'In part, it is. That is why it measures 21 signs that studies and manuals link to good looks, such as too much information, contrast and the size of the letters. It is good at pointing out what to improve, and no replacement for the opinion of your audience.',
        },
        {
          question: 'Do I need to know how to code?',
          answer:
            'Not to read it. Each problem says what happens and who usually fixes it. The technical details are kept for you to send to whoever looks after the site.',
        },
        {
          question: 'Does the report card certify my site?',
          answer:
            'No. It shows what the page meets and does not meet among the criteria it checks. A certification takes an accredited organization and people who evaluate.',
        },
      ],
    },
    last: { title: 'Find out your page’s grade', button: 'Paste the address' },
  },

  live: {
    title: (site) => `Grading ${site}`,
    starting: 'Starting the evaluation',
    lead: 'It goes on even if you leave this page. The report card opens as soon as it ends.',
    elapsed: (time) => `Time: ${time}`,
    cancel: 'Cancel evaluation',
    stagesLabel: 'Stages of the evaluation',
    stages: {
      intake: 'Check the address',
      recon: 'Make the first visit',
      plan: 'Make the plan',
      specialists: 'Evaluate the page',
      report: 'Settle the grades',
    },
    states: { done: 'Done', running: 'Now', waiting: 'Waiting', failed: 'Stopped' },
    specialists: 'Who is evaluating',
    noSpecialists: 'The specialists show here once the plan is ready.',
    queued: 'Waiting',
    alone: 'Waits for the others to finish, to measure undisturbed',
    retrying: 'Trying again',
    finished: 'Finished',
    unfinished: 'Could not finish',
    checked: (n) => many(n, 'check', 'checks'),
    problems: (n) => (n === 0 ? 'no problems' : many(n, 'problem', 'problems')),
    found: 'What has shown up',
    nothingFound: 'No problems so far.',
    end: {
      completed: 'Evaluation finished. Opening the report card.',
      blocked: 'The site turned the visit away. Opening what could be recorded.',
      cancelled: 'Evaluation cancelled. Opening what could be recorded.',
      failed: 'The evaluation stopped before the end. Opening what could be recorded.',
    },
    open: 'Open the report card',
    errorTitle: 'The evaluation stopped with an error',
    noReason: 'The server gave no reason.',
    back: 'Back to the start',
    lostTitle: 'This page lost touch with the evaluation',
    lost: 'The server stopped answering or was restarted. If the evaluation finished, its report card is stored.',
    seeReports: 'See your report cards',
    load: {
      title: (site) => `Start the stamina test on ${site}?`,
      detail: (steps, each, most) =>
        `It opens ${steps} connections at a time, ${each} for each stage, ${most} at most. It only requests the page, and stops early if errors pass 5% or answers become five times slower.`,
      accept: 'Start the test',
      skip: 'Skip it',
    },
  },

  report: {
    loading: 'Opening the report card',
    missingTitle: 'This report card is no longer here',
    missing: 'It was deleted, by you or at the end of its storage period, or the evaluation did not finish.',
    errorTitle: 'The report card did not open',
    again: 'Grade it again',
    save: 'Download the report card',
    saveAs: {
      title: 'Which format do you want?',
      pdf: {
        name: 'PDF',
        about:
          'To print, attach or send in a message. Every explanation is already open; the technical details are only in the HTML.',
      },
      html: {
        name: 'HTML',
        about: 'To read in a browser, even offline. The technical details open with a click.',
      },
      busy: 'Making the PDF…',
      failed: 'The PDF was not made. Try again, or download the HTML.',
      cancel: 'Cancel',
    },
    onPaper:
      'The technical details, with the proof of each failure, the list of criteria and the sources, are in the HTML version of this report card.',
    page: (n, total) => `Page ${n} of ${total}`,
    fileName: (site, day, format) => `report-card-${site}-${day}.${format}`,
    technical: 'Technical grade',
    design: 'Design grade',
    noGrade: 'No grade',
    grade: (grade, score) => `${grade}, ${score} of 100`,
    run: (when, criteria, screens, took) =>
      criteria === 0
        ? `Evaluated on ${when}, in ${took}.`
        : `Evaluated on ${when}: ${many(criteria, 'criterion', 'criteria')} on ${many(screens, 'screen', 'screens')}, in ${took}.`,
    technicalMeaning: {
      A: 'It works very well: almost nothing gets in a visitor’s way.',
      B: 'It works well, with a few points to put right.',
      C: 'It works, but visitors notice its failures.',
      D: 'It has failures that get in the way of many visitors.',
      F: 'It has serious failures that put off or stop some visitors.',
      none: 'Too little could be checked to give a grade.',
    },
    designMeaning: {
      A: 'A current, well-kept look.',
      B: 'A good look, with details to polish.',
      C: 'A correct look that does not help as much as it could.',
      D: 'A weak look, with several signs of neglect or age.',
      F: 'A dated or neglected look that shows at first sight.',
      none: 'The page did not let enough be measured to give a grade.',
      notYet: 'The version that made this report card did not evaluate the design yet.',
    },
    ended: {
      completed: 'The evaluation finished without a grade.',
      blocked: 'The site turned the visit away, so there is no grade.',
      cancelled: 'The evaluation was cancelled before the end.',
      failed: 'The evaluation stopped before the end.',
    },
    causes: {
      notFound: 'The address was not found. Check that it is spelled right and that the site is up.',
      private:
        'The address belongs to an internal network, not to a public site. To grade a site on this computer, start the tool with ASV_ALLOW_LOCAL=1.',
      invalid: 'The address is incomplete or is not a page. An example: www.yoursite.com.',
      slow: 'The site took too long to answer. Try again in a while.',
      robots:
        'The site showed a check against robots instead of the page, and the tool does not try to get past it. If the site is yours, let the visit through during the evaluation.',
      login: 'The page asks for an account, and the tool only grades what any visitor sees.',
      region: 'The site does not serve visits from this region, or cannot show the page for legal reasons.',
      denied:
        'The site denied access, perhaps through a firewall. If the site is yours, let the visit through during the evaluation.',
      busy: 'The site said it is getting too many requests. Wait a few minutes and try again.',
      unreachable: 'The site did not open. Check that it is up and try again.',
      cancelled: 'What had already been checked is below.',
      other: 'The reason is below, for whoever looks after the tool.',
    },
    index: 'In this report card',
    moved: (grade, from, to) =>
      from === to
        ? `${grade.toLowerCase()} unchanged (${to})`
        : `${grade.toLowerCase()} from ${from} to ${to}`,
    medals: {
      title: 'Your medals',
      see: 'See the medals',
      count: (won, all) =>
        won === 0
          ? `None of the ${String(all)} medals yet. Every fix brings one closer.`
          : `The page earned ${String(won)} of ${String(all)} medals.`,
      tiers: { gold: 'gold', silver: 'silver', bronze: 'bronze' },
      earned: 'Earned.',
      locked: 'Still to earn.',
      next: (points, tier) =>
        points === 1 ? `1 point away from ${tier}.` : `${String(points)} points away from ${tier}.`,
      problems: (n) => (n === 1 ? '1 problem left to solve.' : `${String(n)} problems left to solve.`),
      unknown: 'What it rewards could not be evaluated.',
      each: {
        design: { name: 'Design', won: 'The page looks good.' },
        technical: { name: 'Technical', won: 'The page works well.' },
        visual: { name: 'All in place', won: 'Nothing broken showed on the page.' },
        responsive: { name: 'Fits every screen', won: 'It passed on every screen evaluated.' },
        dom: { name: 'Open to all', won: 'Structure and accessibility had no problems in the tests.' },
        console: { name: 'Clean code', won: 'No code error showed.' },
        network: {
          name: 'Network in order',
          won: 'Requests, protections and privacy had no problems in the tests.',
        },
        performance: { name: 'Fast', won: 'It loaded and responded within what is expected.' },
        progress: {
          name: 'Progress',
          won: 'One grade went up and none went down since the last evaluation.',
          how: 'Fix a problem and evaluate again: one grade has to go up without the other going down.',
        },
      },
    },
    summary: {
      worst: {
        design: (problem) => `In the design, what weighs the most: ${problem}.`,
        technical: (problem) => `In the technical part, what weighs the most: ${problem}.`,
      },
      clean: 'No criterion took points.',
      good: (list) => `What is already good: ${list}.`,
      path: (n, grades) => `With ${n === 1 ? 'the first fix' : `the first ${String(n)} fixes`}: ${grades}.`,
      start: 'See where to start',
      byClaude: 'Written by Claude from the results. Fixed rules work out the grades.',
      citations: 'See the results it cites',
    },
    warnings: {
      missing: (areas, one) =>
        one
          ? `One area could not be evaluated: ${areas}. The technical grade does not cover it.`
          : `Some areas could not be evaluated: ${areas}. The technical grade does not cover them.`,
      heldAgents: 'So the technical grade goes no higher than B.',
      coverage: (done, all) =>
        `Only ${done} of ${all} checks reached a result. Read the technical grade with care.`,
      heldCoverage: 'So it goes no higher than B.',
      withheld: 'So there is no technical grade.',
      again: 'Grading it again usually solves it.',
      regraded: (old) =>
        `This report card comes from an earlier version, which gave ${old}. The grade now follows the current rules, in which every failure costs points.`,
    },
    since: (when, grades) => `Since the evaluation of ${when}: ${grades}.`,
    priorities: {
      title: 'Start here',
      lead: 'What costs the most points, in the order worth fixing. In the margin, the grade after each fix.',
      from: (before, after) => `from ${before} to ${after}`,
      total: (n, grades) => `With ${n === 1 ? 'this fix' : `these ${String(n)} fixes`}: ${grades}.`,
      none: 'Nothing cost this page points. The suggestions further down can still improve it.',
      next: 'Someone else does the fixing? Download the report card and send it to whoever looks after the site: it opens offline and carries the proof of every failure. Then grade the page again to see how far each grade moved.',
    },
    explained: {
      fix: 'How to fix it',
      here: 'On this site',
      byClaude: 'explained by Claude',
      examples: (n, texts) => `${n === 1 ? 'An example' : 'Examples'} on the page: ${texts}.`,
      quote: (text) => `“${text}”`,
      showed: (times, everywhere, screens) => {
        const count = times > 1 ? ` ${String(times)} times` : times === 1 && !everywhere ? ' once' : '';
        const where = everywhere ? ' on every screen evaluated' : screens && ` on ${screens}`;
        return `It showed${count}${count && where ? ',' : ''}${where}.`;
      },
      everywhere: 'every screen evaluated',
      measured: (label, value, limit) => `${label}: ${value}; expected ${limit}.`,
      computer: 'on the computer',
      phone: 'on the phone',
      ideal: (value) => `ideal: ${value}`,
      basis: 'Based on',
      ownRule: 'what the page itself promises',
      practice: 'a good practice the tool adopted',
      who: (role) => `Who usually fixes it: ${role}.`,
      proof: 'Technical details',
      proofNote: 'For whoever will fix it.',
      sameCause: (problem) => `It has the same cause as “${problem}”, and the points were counted there.`,
      likely: 'It showed, but did not repeat when we checked again.',
    },
    designPart: {
      title: 'The design',
      lead: 'Research shows that people judge the look of a site by four aspects. This is how the page does in each.',
      compared: (tens, sites) =>
        `${
          tens === 0
            ? 'By the measures, it is among the 10% with the lowest grade'
            : tens === 9
              ? 'By the measures, it is among the 10% with the highest grade'
              : `By the measures, it is ahead of ${String(tens)} in 10`
        }, compared with the home pages of ${String(sites)} popular sites in Brazil.`,
      kept: 'No points lost',
      good: (list) => `Already good: ${list}.`,
      small: 'Nothing here needs fixing: the points come from small distances from the ideal.',
      noScore: 'The page did not let its design be measured.',
      review: 'A designer’s eye',
      reviewNote: (model) =>
        `An opinion written by Claude (${model}), which looked at the page. It is worth half of the design grade; the measures are worth the other half.`,
      strengths: 'What works',
      improve: 'What to change',
      where: 'Where',
      reviewed: (score) => `Claude: ${score} of 100`,
      noReview: 'Claude’s opinion was asked for but did not come. The grade uses the measures only.',
    },
    technicalPart: {
      title: 'The technical part',
      lead: (all, passed, failed, review) =>
        `Of ${many(all, 'criterion that applies', 'criteria that apply')} to this page, ${String(passed)} passed, ${String(failed)} failed and ${many(review, 'needs', 'need')} a person to take a look.`,
      subjects: {
        title: 'In each subject',
        count: (passed, all) => `${String(passed)} of ${many(all, 'criterion', 'criteria')}`,
        basis: 'The subjects are the quality characteristics of the ISO/IEC 25010 standard.',
        outside: (list) => `Out of reach of an automated test: ${list}.`,
      },
      screens: {
        title: 'On each screen',
        lead: (n) =>
          `The same page, opened on ${many(n, 'screen', 'screens')}. Only the criteria that depend on the screen count here, such as text cut short, tiny letters and scrolling sideways.`,
        group: (screens, n) => `${screens}: ${n === 0 ? 'no problems' : many(n, 'problem', 'problems')}.`,
        same: (n) =>
          n === 0
            ? 'None of them showed a problem.'
            : `The result was the same on all of them: ${many(n, 'problem', 'problems')}.`,
        missed: (screens) => `${screens}: the page did not open, so there is no result.`,
        matrix: 'See what showed on each screen',
        problem: 'Problem',
        none: 'No screen could be evaluated.',
      },
      failed: 'What failed',
      failedLead: 'The confirmed failures, with what happens and how to fix each one.',
      toCheck: 'Worth a look',
      toCheckLead:
        'These are signs of a problem that only a person can confirm. So they cost fewer points than a failure.',
      free: 'Suggestions that cost no points',
    },
    method: {
      title: 'How we evaluate',
      lead: 'Six specialist agents open the page as a visitor does and check each criterion against a recognized source or, when none applies, against what the page itself promises. Whatever fails is checked again, when possible, before it counts.',
      foundationsTitle: 'What it is based on',
      foundations: [
        {
          name: 'ISO/IEC 25010:2023',
          url: 'https://www.iso.org/standard/78176.html',
          gives: 'the subjects of the technical part.',
        },
        {
          name: 'ISO/IEC 25023:2016',
          url: 'https://www.iso.org/standard/35747.html',
          gives: 'the way to measure, with what passed and what was evaluated in sight.',
        },
        {
          name: 'ISO/IEC 25040:2024',
          url: 'https://www.iso.org/standard/83467.html',
          gives: 'the five stages of the evaluation.',
        },
        {
          name: 'ISTQB CTFL 4.0.1',
          url: 'https://www.istqb.org/wp-content/uploads/2024/11/ISTQB_CTFL_Syllabus_v4.0.1.pdf',
          gives: 'the test techniques and the order by risk.',
        },
        {
          name: 'ISO/IEC/IEEE 29119-3:2021',
          url: 'https://www.iso.org/standard/79429.html',
          gives: 'what the record keeps, so that someone else can check it.',
        },
        {
          name: 'WCAG 2.2',
          url: 'https://www.w3.org/TR/WCAG22/',
          gives: 'accessibility. The Brazilian standard, ABNT NBR 17225:2025, builds on it too.',
        },
        {
          name: 'VisAWI',
          url: 'https://aupsy.uni-wuppertal.de/en/instrumente/visawi/',
          gives: 'the four aspects of the design, from the research of Moshagen and Thielsch (2010).',
        },
      ],
      mps: 'Do you follow TMMi, CMMI or MPS.BR? Keep this report card as evidence of the test. It certifies neither the company nor the site.',
      purposeTitle: 'What this page has to get right',
      purpose: (type, goal, risks) =>
        `Recognized as ${type}. Visitors come to ${goal}. So the specialists looked first at what gets in the way the most here: ${risks}. The type sets the order of the tests, and does not change what a failure weighs.`,
      gradesTitle: 'How a grade is made',
      technicalRule: (critical, major, minor) =>
        `Each grade starts at 100, and every problem takes a share of what is left. In the technical one, a critical failure takes ${critical}, a serious one ${major} and a moderate one ${minor}. What only a person can confirm takes about a third of that.`,
      designRule: (major, minor) =>
        `In the design, each criterion compares the measure with the ideal: it takes up to ${major} if it weighs a lot, or up to ${minor} if it weighs less.`,
      scale: 'A runs from 90 up, B from 80, C from 70, D from 60, and F is anything below.',
      limitsTitle: 'What this report card does not say',
      limits: [
        'What the other pages of the site are like, or the system behind them. This report card is only about the page at the address above.',
        'What real people feel when they use the site. For that, watch someone use the page.',
        'How the page behaves on a real device, at another time, from another place or for someone signed in to an account. The screens here are simulated: close, but not the same.',
        'Whether the page complies with the law. Accessibility and cookies need a specialist’s check.',
        'Whether your audience finds the site beautiful. The design grade was calibrated on 273 sites, 200 of them among the most accessed in Brazil. An artificial intelligence rated their images, corrected with the ratings people gave to other sites. On 67 popular sites kept apart, it was 12 points off on average.',
      ],
      sourcesTitle: 'The sources this report card cites',
    },
    record: {
      title: 'Technical record',
      lead: 'Everything the evaluation recorded, for whoever wants to check or repeat it.',
      checks: 'Every criterion',
      criterion: 'Criterion',
      result: 'Result',
      detail: 'What was seen',
      source: 'Source',
      stagesTitle: 'The five stages of ISO/IEC 25040',
      stages: {
        establish: (page) =>
          `Decide what to evaluate: the page was recognized as ${page}, and the criteria that apply to that kind were chosen.`,
        specify: (n) =>
          `Decide how to measure it: ${String(n)} criteria, with rules and limits set before looking at the page.`,
        design: (agents, screens) =>
          `Plan: ${many(agents, 'specialist', 'specialists')} and ${many(screens, 'screen', 'screens')}, with time and limits that do not weigh on the site.`,
        execute: (results, took) => `Evaluate: ${results} checks in ${took}.`,
        conclude: (passed, failed, review, rest) =>
          `Conclude: ${many(passed, 'criterion', 'criteria')} passed, ${String(failed)} failed and ${String(review)} to check. ${rest > 0 ? `${many(rest, 'other', 'others')} did not apply to this page or reached no result. ` : ''}Fixed rules turned that into the two grades.`,
      },
      agentsTitle: 'Who evaluated what',
      agent: 'Specialist',
      criteria: 'Criteria',
      sources: 'Sources',
      notRun: 'Did not evaluate',
      ownRules: 'What the page itself promises',
      incidents: 'Shared causes',
      incidentsNote: 'Failures with the same proof count only once.',
      profile: 'What the coordinator recognized and planned',
      pageType: 'Kind of page',
      rendering: 'Rendering',
      language: 'Language',
      technologies: 'Technologies',
      features: 'Features',
      notFound: 'none recognized',
      undeclared: 'not declared',
      timeline: 'Timeline',
      steps: 'Steps of each specialist',
      stepCount: (n) => many(n, 'step', 'steps'),
      attempts: (n) => many(n, 'attempt', 'attempts'),
      skills: 'Knowledge used',
      environment: 'Environment',
      engine: 'Tool',
      browsers: 'Browsers',
      system: 'System',
      schema: 'Report card format',
      privacy: 'Privacy',
      textOnly: 'This report card is text only: no image of the page is kept.',
      nothingCovered: 'Nothing that looked like personal data had to be covered.',
      covered: (kinds) => `What looked like personal data was covered: ${kinds}.`,
      kinds: {
        email: ['email', 'emails'],
        cpf: ['CPF number', 'CPF numbers'],
        cnpj: ['CNPJ number', 'CNPJ numbers'],
        phone: ['phone number', 'phone numbers'],
        card: ['card number', 'card numbers'],
        ip: ['IP address', 'IP addresses'],
        parameter: ['address parameter', 'address parameters'],
        credential: ['credential', 'credentials'],
      },
      claudeOff: 'Nothing was sent to Claude.',
      claudeOn: 'Claude was used: texts with personal data covered may have been sent to the Anthropic API.',
      claudeImages:
        'Images of the page, with its form fields covered, were sent too, because you asked for the design opinion.',
      claudeCost: (amount) => `This cost about ${amount} on the Anthropic account set up on this server.`,
      deletes: (when) =>
        `On ${when}, the tool deletes the stored report card. A downloaded file stays with whoever has it.`,
      exports: 'Other formats',
      exportsNote: 'To keep, to compare or to plug into an automated process.',
      json: 'Full data (JSON)',
      junit: 'Result for continuous integration (JUnit)',
    },
  },
  purposes: {
    store: {
      goal: 'compare products and buy with confidence',
      risks: 'a faulty price, photo or buy button, and a slow page',
    },
    article: {
      goal: 'read without effort',
      risks: 'text too small or too pale, and ads that push or cover it',
    },
    app: {
      goal: 'finish a task and trust the result',
      risks: 'buttons that do nothing, errors the page hides and controls the keyboard cannot reach',
    },
    docs: {
      goal: 'find an answer quickly',
      risks: 'a search or an index that does not lead to it, and tables that do not fit a phone',
    },
    landing: {
      goal: 'understand the offer in seconds and take the next step',
      risks: 'no clear title or no button that stands out, a slow page and a careless look',
    },
    form: {
      goal: 'fill it in once and get it right',
      risks: 'fields without a name, targets too small for a finger and data sent without protection',
    },
    error: {
      goal: 'learn what happened and find the way back',
      risks: 'a message that does not explain and no link to go on',
    },
    unknown: {
      goal: 'do what its title and buttons promise',
      risks: 'the main content or action missing, covered or slow',
    },
  },
  pageTypes: {
    error: 'an error page',
    unknown: 'a page of no known kind',
    store: 'a store',
    article: 'an article',
    app: 'an app',
    docs: 'documentation',
    landing: 'a landing page',
    form: 'a form',
  },
};
