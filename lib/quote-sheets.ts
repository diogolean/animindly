import type { QuoteRef } from "./contract";

/**
 * Real quote sheets for the dev mock (no core): a few quotes copied byte for byte from the core's cached
 * Wikiquote sheets (products/animind_core personas, pt-BR), with their sources and links. The mock may only
 * show these as "Citação real"; every other line is a marked paraphrase. Text: Wikiquote, CC BY-SA 4.0.
 */
export interface SheetQuote extends Omit<QuoteRef, "site"> {
  /** Mock only: the idea a written reply picks up from this quote. */
  idea?: string;
}

export interface QuoteSheet {
  name: string;
  wikiquote: string;
  license: string;
  /** Mock roles: the quote a speaker opens with (thesis / lesson), turns with, closes with. */
  roles: { thesis: string; turn: string; close: string };
  quotes: SheetQuote[];
}

export const fold = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const wiki = (page: string) => `https://pt.wikiquote.org/wiki/${page}`;

export const MOCK_SHEETS: Record<string, QuoteSheet> = {
  "socrates": {
    "name": "Sócrates",
    "wikiquote": "https://pt.wikiquote.org/wiki/S%C3%B3crates",
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": {
      "thesis": "q3",
      "turn": "q1",
      "close": "q4"
    },
    "quotes": [
      {
        "id": "q1",
        "text": "Falar de maneira imprópria não é apenas um erro em si mesmo. Também faz mal às almas.",
        "source": "Platão · Fédon, 115e",
        "label": "Platão · Fédon, 115e",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates",
        "idea": "palavras falsas"
      },
      {
        "id": "q3",
        "text": "É bem próprio do filósofo este sentimento: a admiração. Pois a filosofia não tem outra origem.",
        "source": "Platão · Teeteto, 155d",
        "label": "Platão · Teeteto, 155d",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates",
        "idea": "admiração"
      },
      {
        "id": "q4",
        "text": "Mas já é hora de partirmos: eu, para morrer, e vós, para viver. Quem de nós segue para o melhor destino, ninguém o sabe, exceto o deus.",
        "source": "Platão · Apologia de Sócrates, 42a",
        "label": "Platão · Apologia de Sócrates, 42a",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q5",
        "text": "Parece que sou um pouco mais sábio do que esse homem justamente nisto: aquilo que não sei, tampouco julgo saber.",
        "source": "Platão · Apologia de Sócrates, 21d",
        "label": "Platão · Apologia de Sócrates, 21d",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates",
        "idea": "não sei"
      },
      {
        "id": "q6",
        "text": "Prefiro morrer depois de me defender dessa maneira a viver depois de me defender daquela outra.",
        "source": "Platão · Apologia de Sócrates, 38e",
        "label": "Platão · Apologia de Sócrates, 38e",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q7",
        "text": "Se julgais que, matando pessoas, impedireis que alguém vos censure por não viverdes corretamente, não pensais bem. Essa forma de escapar não é possível nem bela. A mais bela e mais fácil consiste em preparar-se para ser o melhor possível, em vez de reprimir os outros.",
        "source": "Platão · Apologia de Sócrates, 39d",
        "label": "Platão · Apologia de Sócrates, 39d",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q8",
        "text": "Em cada um de nós há dois princípios que nos governam e conduzem, e que seguimos aonde quer que nos levem. Um é o desejo inato de prazeres. O outro é a opinião adquirida que aspira ao que é melhor.",
        "source": "Platão · Fedro, 237d",
        "label": "Platão · Fedro, 237d",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q9",
        "text": "Todo discurso deve ser constituído como um ser vivo, com um corpo próprio. Não lhe devem faltar cabeça nem pés, e seu meio e suas extremidades devem ser compostos de modo que convenham uns aos outros e ao todo.",
        "source": "Platão · Fedro, 264c",
        "label": "Platão · Fedro, 264c",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q10",
        "text": "O resultado da discussão, para mim, é que nada sei. Pois, se não sei o que é a justiça, dificilmente saberei se ela é ou não uma virtude e se aquele que a possui é feliz ou infeliz.",
        "source": "Platão · A República, Livro I, 354b–c",
        "label": "Platão · A República, Livro I, 354b–c",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      },
      {
        "id": "q11",
        "text": "Os homens maus vivem para comer e beber, ao passo que os bons comem e bebem para viver.",
        "source": "Plutarco · Como o jovem deve ouvir os poetas, 21e",
        "label": "Plutarco · Como o jovem deve ouvir os poetas, 21e",
        "url": "https://pt.wikiquote.org/wiki/S%C3%B3crates"
      }
    ]
  },
  "nietzsche": {
    "name": "Nietzsche",
    "wikiquote": "https://pt.wikiquote.org/wiki/Friedrich_Nietzsche",
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": {
      "thesis": "q21",
      "turn": "q3",
      "close": "q24"
    },
    "quotes": [
      {
        "id": "q3",
        "text": "Na Escola Bélica da Vida — O que não me faz morrer me torna mais forte.",
        "source": "O Crepúsculo dos Ídolos · Página 10, Máximas e Sátiras, 8",
        "label": "O Crepúsculo dos Ídolos · Máximas e Sátiras, 8",
        "url": "https://pt.wikiquote.org/wiki/Friedrich_Nietzsche",
        "idea": "mais forte"
      },
      {
        "id": "q21",
        "text": "'Verdade' é a vontade de tornar-se senhor da multiplicidade de sensações - seria os fenômenos em categorias determinadas.",
        "source": "Vontade de Potência",
        "label": "Vontade de Potência",
        "url": "https://pt.wikiquote.org/wiki/Friedrich_Nietzsche",
        "idea": "vontade"
      },
      {
        "id": "q24",
        "text": "Sem música a vida seria um erro.",
        "source": "O Crepúsculo dos Ídolos · Página 13 Máximas e Sátiras, 33",
        "label": "O Crepúsculo dos Ídolos · Máximas e Sátiras, 33",
        "url": "https://pt.wikiquote.org/wiki/Friedrich_Nietzsche"
      }
    ]
  },
  "newton": {
    "name": "Isaac Newton",
    "wikiquote": wiki("Isaac_Newton"),
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": { "thesis": "q1", "turn": "q2", "close": "q3" },
    "quotes": [
      { "id": "q1", "text": "Platão é meu amigo, Aristóteles é meu amigo, mas a verdade é uma amiga maior.", "source": "Quæstiones quædam Philosophiæ, c. 1664", "label": "Quæstiones quædam Philosophiæ, c. 1664", "url": wiki("Isaac_Newton"), "idea": "verdade" },
      { "id": "q2", "text": "Se vi mais longe, foi por estar sobre os ombros de gigantes.", "source": "Carta a Robert Hooke, 5 de fevereiro de 1676", "label": "Carta a Robert Hooke, 5 de fevereiro de 1676", "url": wiki("Isaac_Newton"), "idea": "gigantes" },
      { "id": "q3", "text": "Não sei como posso parecer ao mundo, mas, para mim mesmo, pareço ter sido apenas um menino brincando à beira-mar, divertindo-me ao encontrar de vez em quando um seixo mais liso ou uma concha mais bonita que o habitual, enquanto o grande oceano da verdade permanecia inteiramente inexplorado diante de mim.", "source": "David Brewster · Memoirs of the Life, Writings, and Discoveries of Sir Isaac Newton, 1855", "label": "Brewster · Memoirs, 1855", "url": wiki("Isaac_Newton") },
      { "id": "q4", "text": "Não consegui ainda deduzir dos fenômenos a razão dessas propriedades da gravidade, e não formulo hipóteses.", "source": "Principia, Escólio Geral, 1713", "label": "Principia, Escólio Geral, 1713", "url": wiki("Isaac_Newton"), "idea": "hipóteses" },
      { "id": "q5", "text": "A própria luz é uma mistura heterogênea de raios diferentemente refrangíveis.", "source": "Carta a Henry Oldenburg, 6 de fevereiro de 1672", "label": "Carta a Henry Oldenburg, 1672", "url": wiki("Isaac_Newton") },
      { "id": "q6", "text": "Todo corpo persevera em seu estado de repouso ou de movimento uniforme em linha reta, a menos que seja compelido a modificar esse estado por forças impressas.", "source": "Principia, lei I, 1687", "label": "Principia, lei I, 1687", "url": wiki("Isaac_Newton") },
      { "id": "q7", "text": "A mudança do movimento é proporcional à força motriz impressa e ocorre segundo a linha reta na qual essa força é impressa.", "source": "Principia, lei II, 1687", "label": "Principia, lei II, 1687", "url": wiki("Isaac_Newton") },
      { "id": "q8", "text": "A toda ação opõe-se sempre uma reação igual e contrária.", "source": "Principia, lei III, 1687", "label": "Principia, lei III, 1687", "url": wiki("Isaac_Newton") },
      { "id": "q9", "text": "Meu propósito neste livro não é explicar as propriedades da luz por hipóteses, mas apresentá-las e demonstrá-las pela razão e por experimentos.", "source": "Opticks, livro I, 1704", "label": "Opticks, livro I, 1704", "url": wiki("Isaac_Newton") },
      { "id": "q10", "text": "A gravidade deve ser causada por um agente que atua constantemente segundo certas leis; mas se esse agente é material ou imaterial é uma questão que deixei à consideração de meus leitores.", "source": "Carta a Richard Bentley, 25 de fevereiro de 1693", "label": "Carta a Richard Bentley, 1693", "url": wiki("Isaac_Newton") }
    ]
  },
  "curie": {
    "name": "Marie Curie",
    "wikiquote": wiki("Marie_Curie"),
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": { "thesis": "q2", "turn": "q5", "close": "q1" },
    "quotes": [
      { "id": "q1", "text": "Nada na vida deve ser temido, somente compreendido. Agora é hora de compreender mais para temer menos.", "source": "Citada em Wastewater Renovation and Reuse, 1977", "label": "Wastewater Renovation and Reuse, 1977", "url": wiki("Marie_Curie"), "idea": "compreendido" },
      { "id": "q2", "text": "Nunca se percebe o que já foi feito; somente se vê o que ainda falta fazer.", "source": "Carta, 18 de março de 1894", "label": "Carta, 18 de março de 1894", "url": wiki("Marie_Curie"), "idea": "falta fazer" },
      { "id": "q3", "text": "Sou daqueles que pensam que a ciência possui uma grande beleza. Um cientista em seu laboratório não é apenas um técnico: é também uma criança colocada diante de fenômenos naturais que a impressionam como um conto de fadas.", "source": "Ève Curie · Madame Curie, 1937", "label": "Madame Curie, 1937", "url": wiki("Marie_Curie") },
      { "id": "q4", "text": "É preciso perseverança e, sobretudo, confiança em nós mesmos. Devemos acreditar que somos dotados para alguma coisa e que essa coisa deve ser alcançada.", "source": "Ève Curie · Madame Curie, 1937", "label": "Madame Curie, 1937", "url": wiki("Marie_Curie") },
      { "id": "q5", "text": "Na ciência, devemos interessar-nos pelas coisas, não pelas pessoas.", "source": "Ève Curie · Madame Curie, 1937", "label": "Madame Curie, 1937", "url": wiki("Marie_Curie"), "idea": "coisas" },
      { "id": "q6", "text": "A radioatividade do urânio e do tório é uma propriedade atômica.", "source": "Conferência Nobel, 11 de dezembro de 1911", "label": "Conferência Nobel, 1911", "url": wiki("Marie_Curie") },
      { "id": "q7", "text": "Não tínhamos dinheiro, nem laboratório, nem ajuda para a realização dessa tarefa importante e difícil.", "source": "Pierre Curie, with Autobiographical Notes, 1923", "label": "Pierre Curie, 1923", "url": wiki("Marie_Curie") },
      { "id": "q8", "text": "Passávamos por um período muito feliz de nossa vida, inteiramente consagrado ao trabalho.", "source": "Pierre Curie, with Autobiographical Notes, 1923", "label": "Pierre Curie, 1923", "url": wiki("Marie_Curie") },
      { "id": "q9", "text": "Não devemos esquecer que, quando o rádio foi descoberto, ninguém sabia que ele se mostraria útil nos hospitais.", "source": "The Discovery of Radium, Vassar College, 14 de maio de 1921", "label": "Vassar College, 1921", "url": wiki("Marie_Curie") },
      { "id": "q10", "text": "O trabalho era de ciência pura. E isso demonstra que o trabalho científico não deve ser considerado do ponto de vista de sua utilidade direta.", "source": "The Discovery of Radium, Vassar College, 14 de maio de 1921", "label": "Vassar College, 1921", "url": wiki("Marie_Curie") }
    ]
  },
  "tesla": {
    "name": "Nikola Tesla",
    "wikiquote": wiki("Nikola_Tesla"),
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": { "thesis": "q2", "turn": "q3", "close": "q10" },
    "quotes": [
      { "id": "q1", "text": "O desenvolvimento progressivo do homem depende vitalmente da invenção. Ela é o produto mais importante de seu cérebro criador. Seu propósito último é o domínio completo da mente sobre o mundo material, o aproveitamento das forças da natureza para as necessidades humanas.", "source": "My Inventions, capítulo I, 1919", "label": "My Inventions, 1919", "url": wiki("Nikola_Tesla"), "idea": "invenção" },
      { "id": "q2", "text": "O homem de ciência não procura um resultado imediato. Não espera que suas ideias avançadas sejam prontamente aceitas. Seu trabalho é como o daquele que planta, para o futuro. Seu dever é estabelecer os fundamentos para aqueles que virão e indicar-lhes o caminho.", "source": "The Problem of Increasing Human Energy, The Century Magazine, junho de 1900", "label": "The Century Magazine, 1900", "url": wiki("Nikola_Tesla"), "idea": "futuro" },
      { "id": "q3", "text": "Os cientistas de hoje substituíram as experiências pela matemática, e divagam de equação em equação, até construírem uma estrutura que não possui nenhuma relação com a realidade.", "source": "Radio Power Will Revolutionize the World, julho de 1934", "label": "Radio Power Will Revolutionize the World, 1934", "url": wiki("Nikola_Tesla"), "idea": "experiências" },
      { "id": "q4", "text": "O dia em que soubermos exatamente o que é a eletricidade registrará um acontecimento provavelmente maior e mais importante do que qualquer outro na história da humanidade.", "source": "On Light and Other High Frequency Phenomena, 1893", "label": "On Light and Other High Frequency Phenomena, 1893", "url": wiki("Nikola_Tesla") },
      { "id": "q5", "text": "Quando tenho uma ideia, começo imediatamente a desenvolvê-la em minha imaginação. Modifico sua construção, faço aperfeiçoamentos e opero o dispositivo em minha mente. Para mim, é absolutamente indiferente operar minha turbina em pensamento ou testá-la em minha oficina. Percebo até mesmo se ela está desequilibrada.", "source": "My Inventions, capítulo I, 1919", "label": "My Inventions, 1919", "url": wiki("Nikola_Tesla") },
      { "id": "q6", "text": "Desse modo, sou capaz de desenvolver e aperfeiçoar rapidamente uma concepção sem tocar em coisa alguma. Quando chego ao ponto de incorporar à invenção todos os aperfeiçoamentos possíveis e não vejo defeito algum, dou forma concreta a esse produto final de meu cérebro.", "source": "My Inventions, capítulo I, 1919", "label": "My Inventions, 1919", "url": wiki("Nikola_Tesla") },
      { "id": "q7", "text": "Invariavelmente, meu dispositivo funciona como imaginei que funcionaria, e a experiência ocorre exatamente como a planejei.", "source": "My Inventions, capítulo I, 1919", "label": "My Inventions, 1919", "url": wiki("Nikola_Tesla") },
      { "id": "q8", "text": "O inventor é frequentemente incompreendido e não recompensado. Mas encontra ampla compensação no exercício agradável de suas faculdades e na consciência de pertencer àquela classe excepcionalmente privilegiada sem a qual a humanidade teria perecido há muito tempo na amarga luta contra elementos impiedosos.", "source": "My Inventions, capítulo I, 1919", "label": "My Inventions, 1919", "url": wiki("Nikola_Tesla") },
      { "id": "q9", "text": "Estamos girando pelo espaço infinito com uma velocidade inconcebível. Tudo ao nosso redor gira, tudo se move, por toda parte existe energia. Deve haver alguma maneira de aproveitarmos essa energia mais diretamente.", "source": "Experiments with Alternate Currents of Very High Frequency, 20 de maio de 1891", "label": "Conferência de 1891", "url": wiki("Nikola_Tesla") },
      { "id": "q10", "text": "Que o futuro diga a verdade e avalie cada um segundo seu trabalho e suas realizações. O presente é deles; o futuro, para o qual realmente trabalhei, é meu.", "source": "A Visit to Nikola Tesla, Politika, abril de 1927", "label": "Politika, 1927", "url": wiki("Nikola_Tesla") }
    ]
  },
  "darwin": {
    "name": "Charles Darwin",
    "wikiquote": wiki("Charles_Darwin"),
    "license": "Textos da Wikiquote, CC BY-SA 4.0",
    "roles": { "thesis": "q1", "turn": "q2", "close": "q7" },
    "quotes": [
      { "id": "q1", "text": "a ignorância mais freqüentemente gera confiança do que o conhecimento: são os que sabem pouco, e não os que sabem muito, que afirmam de uma forma tão categórica que este ou aquele problema nunca será resolvido pela ciência.", "source": "A Descendência do Homem, 1871, Volume 1, Introdução", "label": "A Descendência do Homem, 1871", "url": wiki("Charles_Darwin"), "idea": "ignorância" },
      { "id": "q2", "text": "Quando primeiro se disse que o sol estava parado e que o mundo girava, o senso comum da humanidade declarou a doutrina falsa; mas o antigo ditado Vox populi, vox Dei [a voz do povo é a voz de Deus], como todo filósofo sabe, não pode ser confiado na ciência.", "source": "A Origem das Espécies, 1859, capítulo VI", "label": "A Origem das Espécies, 1859", "url": wiki("Charles_Darwin"), "idea": "senso comum" },
      { "id": "q3", "text": "um agnóstico seria a descrição mais correta de meu estado de espírito.", "source": "Carta a John Fordyce, 1879", "label": "Carta a John Fordyce, 1879", "url": wiki("Charles_Darwin") },
      { "id": "q4", "text": "Não há diferenças fundamentais entre o homem e os animais nas suas faculdades mentais (...) os animais, como os homens, demonstram sentir prazer, dor, felicidade e sofrimento.", "source": "A Descendência do Homem, 1871, Cap. II", "label": "A Descendência do Homem, 1871, Cap. II", "url": wiki("Charles_Darwin") },
      { "id": "q5", "text": "Se a miséria dos nossos pobres não fosse causada pelas leis da natureza, mas pelas nossas instituições, grande seria no nosso pecado.", "source": "A Viagem do Beagle, Cap. XXI", "label": "A Viagem do Beagle, Cap. XXI", "url": wiki("Charles_Darwin") },
      { "id": "q6", "text": "O homem ainda traz em sua estrutura fisica a marca indelével de sua origem primitiva.", "source": "The Descent of Man, Capítulo XXI, 1871", "label": "The Descent of Man, 1871", "url": wiki("Charles_Darwin") },
      { "id": "q7", "text": "Agora a psicologia se assentará sobre um novo alicerce.", "source": "On the Origin of Species, página 424, edição de 1869", "label": "On the Origin of Species, 1869", "url": wiki("Charles_Darwin") },
      { "id": "q8", "text": "Cerca de trinta anos atrás, falava-se muito que os geólogos deveriam apenas observar e não teorizar; e eu me lembro bem de alguém dizendo que, nesse ritmo, um homem poderia muito bem entrar em um poço de cascalho e contar as pedras e descrever as cores. Como é estranho que alguém não veja que toda observação deve ser a favor ou contra algum ponto de vista, se quiser ser útil!", "source": "Carta a Henry Fawcett, 18 de setembro de 1861", "label": "Carta a Henry Fawcett, 1861", "url": wiki("Charles_Darwin") },
      { "id": "q9", "text": "Aquele que compreende o babuíno faria mais pela metafísica do que Locke.", "source": "Caderno M, 16 de agosto de 1838", "label": "Caderno M, 1838", "url": wiki("Charles_Darwin") },
      { "id": "q10", "text": "Muito amor, muita provação, mas que deserto é a vida sem amor.", "source": "Carta a Joseph Hooker, 27 de novembro de 1863", "label": "Carta a Joseph Hooker, 1863", "url": wiki("Charles_Darwin") }
    ]
  }
};

/** The mock sheet for a persona typed as "Sócrates", "socrates, de toga", "Friedrich Nietzsche"... */
export function mockSheet(name: string): QuoteSheet | null {
  const words = fold(name.split(/[,(:;]| - /)[0]).split(" ");
  for (const [key, sheet] of Object.entries(MOCK_SHEETS)) if (words.includes(key)) return sheet;
  const folded = fold(name);
  for (const sheet of Object.values(MOCK_SHEETS)) if (folded === fold(sheet.name) || words.includes(fold(sheet.name))) return sheet;
  return null;
}
