import type { Section } from './lines'

export const combatSections: Section[] = [
  {
    id: 'actions',
    title: { es: 'Acciones', en: 'Actions' },
    lines: [
      {
        id: 'action.attack',
        entry: 'action.attack',
        name: { es: 'Atacar', en: 'Attack' },
        text: {
          es: 'Con un arma o sin armas. Puedes sacar o guardar un arma.',
          en: 'With a weapon or unarmed. You can draw or stow one weapon.',
        },
        glance: { text: { es: 'Con un arma o sin armas.', en: 'With a weapon or unarmed.' } },
      },
      {
        id: 'action.help',
        entry: 'action.help',
        name: { es: 'Ayudar', en: 'Help' },
        text: {
          es: 'Ventaja a un aliado en su siguiente prueba, si eres competente en ella, o al atacar a un enemigo que tengas a {5} o menos.',
          en: 'Give an ally Advantage on their next check, if you’re proficient in it, or on an attack against an enemy within {5} of you.',
        },
        glance: {
          text: {
            es: 'Das ventaja a una prueba, si eres competente, o a un ataque a quien tengas a {5}.',
            en: 'Give Advantage on a check, if you’re proficient, or against a foe within {5}.',
          },
        },
      },
      {
        id: 'action.search',
        entry: 'action.search',
        name: { es: 'Buscar', en: 'Search' },
        text: {
          es: 'Percepción, Perspicacia, Medicina o Supervivencia.',
          en: 'Perception, Insight, Medicine or Survival.',
        },
      },
      {
        id: 'action.dash',
        entry: 'action.dash',
        name: { es: 'Correr', en: 'Dash' },
        text: {
          es: 'Este turno puedes moverte otra vez tu velocidad.',
          en: 'You can move your Speed again this turn.',
        },
        glance: { text: { es: 'Te mueves otra vez tu velocidad.', en: 'Move your Speed again.' } },
      },
      {
        id: 'action.disengage',
        entry: 'action.disengage',
        name: { es: 'Destrabarse', en: 'Disengage' },
        text: {
          es: 'El resto del turno, moverte no provoca ataques de oportunidad.',
          en: 'Moving doesn’t provoke Opportunity Attacks for the rest of the turn.',
        },
        glance: {
          text: { es: 'Moverte no provoca ataques.', en: 'Moving provokes no attacks.' },
        },
      },
      {
        id: 'action.hide',
        entry: 'action.hide',
        name: { es: 'Esconderse', en: 'Hide' },
        text: {
          es: 'Sigilo CD 15, sin que te vean: en una zona muy oscura o tras cobertura tres cuartos o completa. Si lo logras, eres invisible.',
          en: 'DC 15 Stealth, out of enemies’ sight: Heavily Obscured, or behind Three-Quarters or Total Cover. If you succeed, you’re Invisible.',
        },
        glance: {
          text: {
            es: 'Sigilo CD 15 sin que te vean: zona muy oscura o cobertura tres cuartos o más.',
            en: 'DC 15 Stealth, unseen; Three-Quarters or Total Cover, or Heavily Obscured.',
          },
        },
      },
      {
        id: 'action.dodge',
        entry: 'action.dodge',
        name: { es: 'Esquivar', en: 'Dodge' },
        text: {
          es: 'Hasta tu siguiente turno, te atacan con desventaja si los ves y salvas DES con ventaja.',
          en: 'Until your next turn, attackers you can see have Disadvantage, and you make Dex saves with Advantage.',
        },
        glance: {
          text: {
            es: 'Te atacan con desventaja si los ves; salvas DES con ventaja.',
            en: 'Attackers you see: Disadvantage. Your Dex saves: Advantage.',
          },
        },
      },
      {
        id: 'action.study',
        entry: 'action.study',
        name: { es: 'Estudiar', en: 'Study' },
        text: {
          es: 'Conocimiento arcano, Historia, Investigación, Naturaleza o Religión.',
          en: 'Arcana, History, Investigation, Nature or Religion.',
        },
        glance: {
          text: {
            es: 'Arcano, Historia, Investigación, Naturaleza o Religión.',
            en: 'Arcana, History, Investigation, Nature or Religion.',
          },
        },
      },
      {
        id: 'action.influence',
        entry: 'action.influence',
        name: { es: 'Influir', en: 'Influence' },
        text: {
          es: 'Si la criatura duda: Carisma, o Trato con animales, contra 15 o su Inteligencia, lo mayor.',
          en: 'If the creature hesitates: Charisma, or Animal Handling, against 15 or its Intelligence, whichever is higher.',
        },
        glance: {
          text: {
            es: 'Si duda: Carisma o Trato con animales, CD 15 o su INT si es mayor.',
            en: 'If it hesitates: Charisma or Animal Handling, DC 15 or its Int if higher.',
          },
        },
      },
      {
        id: 'action.magic',
        entry: 'action.magic',
        name: { es: 'Magia', en: 'Magic' },
        text: {
          es: 'Lanzas un conjuro que tarde una acción, o usas un rasgo u objeto mágico que la pida.',
          en: 'Cast a spell with a casting time of an action, or use a feature or magic item that needs this action.',
        },
        glance: {
          text: { es: 'Conjuro, rasgo u objeto mágico.', en: 'A spell, feature or magic item.' },
        },
      },
      {
        id: 'action.ready',
        entry: 'action.ready',
        name: { es: 'Preparar una acción', en: 'Ready' },
        text: {
          es: 'Dices qué esperas y con qué responderás. Si pasa antes de tu siguiente turno, usas tu reacción.',
          en: 'Say what you’re waiting for and how you’ll respond. If it happens before your next turn, use your Reaction.',
        },
        glance: {
          text: {
            es: 'Dices qué esperas y con qué responderás: será tu reacción.',
            en: 'Name a trigger and a response: it will be your Reaction.',
          },
        },
      },
      {
        id: 'action.utilize',
        entry: 'action.utilize',
        name: { es: 'Utilizar', en: 'Utilize' },
        text: { es: 'Usas un objeto que no sea mágico.', en: 'Use a nonmagical object.' },
        glance: { text: { es: 'Un objeto que no sea mágico.', en: 'A nonmagical object.' } },
      },
    ],
  },
  {
    id: 'cover',
    title: { es: 'Cobertura', en: 'Cover' },
    lines: [
      {
        id: 'cover.half',
        entry: 'rule.cover',
        name: { es: 'Media', en: 'Half' },
        text: { es: '+2 a la CA y a salvar DES.', en: '+2 to AC and Dex saves.' },
      },
      {
        id: 'cover.three-quarters',
        entry: 'rule.cover',
        name: { es: 'Tres cuartos', en: 'Three-Quarters' },
        text: { es: '+5 a la CA y a salvar DES.', en: '+5 to AC and Dex saves.' },
      },
      {
        id: 'cover.total',
        entry: 'rule.cover',
        name: { es: 'Completa', en: 'Total' },
        text: { es: 'No se le puede elegir directamente.', en: 'Can’t be targeted directly.' },
        glance: { text: { es: 'No se le elige directamente.', en: 'Can’t be targeted directly.' } },
      },
    ],
  },
  {
    id: 'moments',
    title: null,
    lines: [
      {
        id: 'rule.concentration',
        entry: 'rule.concentration',
        name: { es: 'Concentración', en: 'Concentration' },
        text: {
          es: 'Al sufrir daño, salva CON contra 10 o la mitad del daño, lo mayor; como mucho, 30.',
          en: 'When you take damage, Con save against 10 or half the damage, whichever is higher; 30 at most.',
        },
        glance: {
          name: { es: 'Concentra\u00adción', en: 'Concen\u00adtration' },
          text: {
            es: 'Al sufrir daño, salva CON: 10 o su mitad, lo mayor; máximo 30.',
            en: 'On damage, Con save: DC 10, or half the damage if higher; 30 at most.',
          },
        },
      },
      {
        id: 'rule.death-saving-throw',
        entry: 'rule.death-saving-throw',
        name: { es: 'A 0 puntos de golpe', en: 'At 0 Hit Points' },
        text: {
          es: 'd20 al empezar tu turno: 10 o más, éxito. Tres éxitos, estable; tres fallos, muerto. Un 1 son dos fallos; con un 20 vuelves con 1 PG.',
          en: 'd20 at the start of your turn: 10 or higher succeeds. Three successes, Stable; three failures, dead. A 1 is two failures; on a 20 you’re back with 1 HP.',
        },
        glance: {
          text: {
            es: 'd20 cada turno: 10 o más, éxito. Tres, estable; tres fallos, muerto. Un 1 son dos fallos; un 20, vuelves con 1 PG.',
            en: 'd20 each turn: 10+ is a success. Three, Stable; three failures, dead. A 1 is two failures; on a 20, 1 HP.',
          },
        },
      },
      {
        id: 'rule.opportunity-attacks',
        entry: 'rule.opportunity-attacks',
        name: { es: 'Ataque de oportunidad', en: 'Opportunity Attack' },
        text: {
          es: 'Reacción: un ataque cuerpo a cuerpo cuando alguien a quien ves sale de tu alcance por sí mismo, no si lo empujan.',
          en: 'Reaction: one melee attack when a creature you can see leaves your reach by itself, not if it’s pushed.',
        },
        glance: {
          text: {
            es: 'Reacción: cuerpo a cuerpo a quien ves salir de tu alcance por sí mismo.',
            en: 'Reaction, one melee attack: someone you see leaves your reach by itself.',
          },
        },
      },
      {
        id: 'rule.unarmed-strike',
        entry: 'rule.unarmed-strike',
        name: { es: 'Agarrar o empujar', en: 'Grapple or Shove' },
        text: {
          es: 'Hasta un tamaño mayor que tú: elige y salva FUE o DES contra 8 + tu mod. de FUE + competencia. Si falla, agarrado; o empujado {5}, o derribado.',
          en: 'Up to one size larger: it chooses a Str or Dex save against 8 + your Str modifier + Proficiency Bonus. If it fails: Grappled; or pushed {5}, or Prone.',
        },
        glance: {
          text: {
            es: 'Hasta un tamaño más. Salva FUE/DES, CD 8 + mod. de FUE + competencia: agarrado, empujado {5} o derribado.',
            en: 'Str or Dex save, DC 8 + Str modifier + proficiency: Grappled, pushed {5} or Prone. Up to one size larger.',
          },
        },
      },
      {
        id: 'rule.grappling',
        entry: 'rule.grappling',
        name: { es: 'Soltarse de un agarre', en: 'Escape a grapple' },
        text: {
          es: 'Una acción: Atletismo o Acrobacias contra la CD del agarre.',
          en: 'An action: Athletics or Acrobatics against the escape DC.',
        },
        glance: {
          name: { es: 'Soltarse', en: 'Escape' },
          text: { es: 'Acción: Atletismo o Acrobacias.', en: 'Action: Athletics or Acrobatics.' },
        },
      },
      {
        id: 'rule.surprise',
        entry: 'rule.surprise',
        name: { es: 'Sorpresa', en: 'Surprise' },
        text: { es: 'Desventaja en tu iniciativa.', en: 'Disadvantage on your Initiative roll.' },
        glance: { text: { es: 'Desventaja en tu iniciativa.', en: 'Disadvantage on Initiative.' } },
      },
    ],
  },
]
