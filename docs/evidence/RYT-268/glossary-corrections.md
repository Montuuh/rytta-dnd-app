# RYT-268 corrections of the Spanish glossary

The extraction of the Spanish PDF split words ("h abilidades") and cut rows of tables. These are all the
corrections made in the test copy, `tests/fixtures/srd/glossary/es.json`: 80 in 60 entries. **The
published SRD pack still has the old text**: only the owner's account can edit and publish it, in the Library.

- "Block" is the paragraph, list or table of the entry, counted from 1. "Summary" is the first line of the entry.
- How they were found: a letter alone that is no Spanish word and no unit after a number; a vowel followed by
  something that is a word only with it; a table whose rows or brackets do not match the English entry; a
  paragraph that ends in a hyphen. The tables were compared with the English entry; a
  split word has a single reading. Nothing else was changed.
- The list the script applies is `scripts/glossary/es-corrections.json` (`node scripts/glossary/correct-es.mjs`,
  after any rebuild of the test copy). The glossary content test fails if one comes back.

## Tables and paragraphs that were cut (5)

| Entry | Id | Where | Before | After |
| --- | --- | --- | --- | --- |
| Influir | `action.influence` | block 5, table | Sabiduría (Trato con / Convencer poco a poco a<br>animales) / una bestia o monstruosidad. | Sabiduría (Trato con animales) / Convencer poco a poco a una bestia o monstruosidad. |
| Lanzamiento de conjuros | `feature.sorcerer-spellcasting` | blocks 4 and 5 | "…conjuros de nivel 1 y superio-" and, in another paragraph, "res, que son los que…" | One paragraph: "…conjuros de nivel 1 y superiores, que son los que…" |
| Desnutrición | `hazard.malnutrition` | block 2, table | Mediano / 0,5 kg / Gargan- / 32 kg tuesco | Mediano / 0,5 kg / Gargantuesco / 32 kg |
| Romper objetos | `rule.breaking-objects` | block 5, table | Grande (carreta, mesa de / 5 (1d10) / 27 (5d10) comedor) | Grande (carreta, mesa de comedor) / 5 (1d10) / 27 (5d10) |
| Augurio | `spell.augury` | block 2, table | Fortuna y / Buenos y malos desdicha | Fortuna y desdicha / Buenos y malos |

## Split words (75)

| Entry | Id | Where | Before | After |
| --- | --- | --- | --- | --- |
| Buscar | `action.search` | block 1 | …“Búsqueda” indica las h abilidades que se… | …“Búsqueda” indica las habilidades que se… |
| Estudiar | `action.study` | summary | …para explorar tus r ecuerdos o examinar… | …para explorar tus recuerdos o examinar… |
| Estudiar | `action.study` | block 1 | …para explorar tus r ecuerdos o examinar… | …para explorar tus recuerdos o examinar… |
| Cegado | `condition.blinded` | block 3 | …tiradas de ataque c ontra ti tienen… | …tiradas de ataque contra ti tienen… |
| Apresado | `condition.restrained` | block 3 | …tiradas de ataque c ontra ti tienen… | …tiradas de ataque contra ti tienen… |
| Pericia | `feature.bard-expertise` | summary | …tus competencias en h abilidades de tu… | …tus competencias en habilidades de tu… |
| Pericia | `feature.bard-expertise` | block 1 | …tus competencias en h abilidades de tu… | …tus competencias en habilidades de tu… |
| Canalizar divinidad | `feature.cleric-channel-divinity` | block 1 | …y todos tras f inalizar un descanso… | …y todos tras finalizar un descanso… |
| Desviar ataques | `feature.monk-deflect-attacks` | summary | …y su daño i ncluya los tipos… | …y su daño incluya los tipos… |
| Desviar ataques | `feature.monk-deflect-attacks` | block 1 | …y su daño i ncluya los tipos… | …y su daño incluya los tipos… |
| Plenitud de cuerpo | `feature.monk-open-hand-wholeness-of-body` | block 1 | …de golpe como m ínimo). Puedes usar… | …de golpe como mínimo). Puedes usar… |
| Canalizar divinidad | `feature.paladin-channel-divinity` | block 1 | …y todos tras f inalizar un descanso… | …y todos tras finalizar un descanso… |
| Alas de dragón | `feature.sorcerer-draconic-dragon-wings` | block 1 | …espalda. Las alas p ermanecen 1 hora… | …espalda. Las alas permanecen 1 hora… |
| Contactar patrón | `feature.warlock-contact-patron` | block 1 | …intermediarios. Ahora puedes c omunicarte directamente, ya… | …intermediarios. Ahora puedes comunicarte directamente, ya… |
| Contactar patrón | `feature.warlock-contact-patron` | block 1 | …preparado. Con este r asgo, puedes lanzar… | …preparado. Con este rasgo, puedes lanzar… |
| Magia del pacto | `feature.warlock-pact-magic` | block 5 | …Cuando ese número a umente, elige conjuros… | …Cuando ese número aumente, elige conjuros… |
| Subclase de brujo | `feature.warlock-warlock-subclass` | block 1 | …te proporciona rasgos c uando alcanzas ciertos… | …te proporciona rasgos cuando alcanzas ciertos… |
| Lanzamiento de conjuros | `feature.wizard-spellcasting` | block 5 | …Cuando ese número a umente, elige conjuros… | …Cuando ese número aumente, elige conjuros… |
| Hender | `mastery.cleave` | summary | …una tirada de a taque cuerpo a… | …una tirada de ataque cuerpo a… |
| Hender | `mastery.cleave` | block 1 | …una tirada de a taque cuerpo a… | …una tirada de ataque cuerpo a… |
| Molestar | `mastery.vex` | summary | …arma y le c ausas daño, tendrás… | …arma y le causas daño, tendrás… |
| Molestar | `mastery.vex` | block 1 | …arma y le c ausas daño, tendrás… | …arma y le causas daño, tendrás… |
| Valor de desafío | `rule.challenge-rating` | block 1 | …No obstante, las c ircunstancias y la… | …No obstante, las circunstancias y la… |
| Canalizador mágico | `rule.spellcasting-focus` | summary | …un objeto que p ueden usar determinadas… | …un objeto que pueden usar determinadas… |
| Canalizador mágico | `rule.spellcasting-focus` | block 1 | …un objeto que p ueden usar determinadas… | …un objeto que pueden usar determinadas… |
| Canalizador mágico | `rule.spellcasting-focus` | block 1 | …tienen un coste e specificado. Algunas clases… | …tienen un coste especificado. Algunas clases… |
| Salpicadura ácida | `spell.acid-splash` | block 1 | …situadas en la e sfera deberán superar… | …situadas en la esfera deberán superar… |
| Destierro | `spell.banishment` | block 1 | …sin ocupar más c ercano si dicho… | …sin ocupar más cercano si dicho… |
| Tentáculos negros | `spell.black-tentacles` | block 1 | …si la supera, p ondrá fin a… | …si la supera, pondrá fin a… |
| Clon | `spell.clone` | block 1 | …Dentro del recipiente e mpleado para lanzar… | …Dentro del recipiente empleado para lanzar… |
| Comunión | `spell.commune` | block 1 | …deidad no tiene i nformación sobre lo… | …deidad no tiene información sobre lo… |
| Contactar con otro plano | `spell.contact-other-plane` | block 1 | …6d6 de daño p síquico y tendrás… | …6d6 de daño psíquico y tendrás… |
| Contingencia | `spell.contingency` | block 1 | …conjuro (llamado “conjuro c ontingente”) como parte… | …conjuro (llamado “conjuro contingente”) como parte… |
| Contingencia | `spell.contingency` | block 1 | …tener un conjuro *c ontingencia* activo al… | …tener un conjuro *contingencia* activo al… |
| Controlar agua | `spell.control-water` | block 3 | …otro lado y t ambién tendrá un… | …otro lado y también tendrá un… |
| Guarda contra la muerte | `spell.death-ward` | block 1 | …al instante sin c ausarle daño, se… | …al instante sin causarle daño, se… |
| Detectar magia | `spell.detect-magic` | block 1 | …alrededor de cualquier o bjeto o criatura… | …alrededor de cualquier objeto o criatura… |
| Detectar pensamientos | `spell.detect-thoughts` | block 3 | …una tirada de s alvación de Sabiduría.… | …una tirada de salvación de Sabiduría.… |
| Puerta dimensional | `spell.dimension-door` | block 1 | …te teletransportes y a parecerá en un… | …te teletransportes y aparecerá en un… |
| Disipar el bien y el mal | `spell.dispel-evil-and-good` | block 3 | …Como acción de m agia, tocas a… | …Como acción de magia, tocas a… |
| Susurros discordantes | `spell.dissonant-whispers` | summary | …que puedas ver d entro del alcance… | …que puedas ver dentro del alcance… |
| Susurros discordantes | `spell.dissonant-whispers` | block 1 | …que puedas ver d entro del alcance… | …que puedas ver dentro del alcance… |
| Embelesar | `spell.enthrall` | block 1 | …de Sabiduría. Cualquier c riatura contra la… | …de Sabiduría. Cualquier criatura contra la… |
| Embelesar | `spell.enthrall` | block 1 | …falla, el objetivo s ufrirá un penalizador… | …falla, el objetivo sufrirá un penalizador… |
| Escudo de fuego | `spell.fire-shield` | block 1 | …fuego de un e scudo cálido o… | …fuego de un escudo cálido o… |
| Libertad de movimiento | `spell.freedom-of-movement` | block 1 | …de apresado o p aralizado. Además, el… | …de apresado o paralizado. Además, el… |
| Esfera congelante | `spell.freezing-sphere` | block 1 | …al impactar y c ausará el mismo… | …al impactar y causará el mismo… |
| Globo de invulnerabilidad | `spell.globe-of-invulnerability` | block 1 | …inferior que se l ance desde fuera… | …inferior que se lance desde fuera… |
| Consagrar | `spell.hallow` | block 6 | …Las criaturas de c ualesquiera tipos que… | …Las criaturas de cualesquiera tipos que… |
| Acelerar | `spell.haste` | block 1 | …sus turnos. Solo p uede utilizar esta… | …sus turnos. Solo puede utilizar esta… |
| Levitar | `spell.levitate` | summary | …alcance se eleva v erticalmente hasta 6… | …alcance se eleva verticalmente hasta 6… |
| Levitar | `spell.levitate` | block 1 | …alcance se eleva v erticalmente hasta 6… | …alcance se eleva verticalmente hasta 6… |
| Relámpago | `spell.lightning-bolt` | block 1 | …de salvación de D estreza; sufrirán 8d6… | …de salvación de Destreza; sufrirán 8d6… |
| Urna mágica | `spell.magic-jar` | block 1 | …Fuerza, Destreza, Constitución, v elocidad y sentidos… | …Fuerza, Destreza, Constitución, velocidad y sentidos… |
| Mansión magnífica | `spell.magnificent-mansion` | block 1 | …pueden realizar las t areas que haría… | …pueden realizar las tareas que haría… |
| Indetectable | `spell.nondetection` | summary | …escondes a un o bjetivo que toques… | …escondes a un objetivo que toques… |
| Indetectable | `spell.nondetection` | block 1 | …escondes a un o bjetivo que toques… | …escondes a un objetivo que toques… |
| Aliado planar | `spell.planar-ally` | block 1 | …las que son e specialmente peligrosas podrían… | …las que son especialmente peligrosas podrían… |
| Polimorfar | `spell.polymorph` | summary | …bestia a una c riatura que puedas… | …bestia a una criatura que puedas… |
| Polimorfar | `spell.polymorph` | block 1 | …bestia a una c riatura que puedas… | …bestia a una criatura que puedas… |
| Polimorfar | `spell.polymorph` | block 1 | …bestia hasta que t ermine el conjuro.… | …bestia hasta que termine el conjuro.… |
| Reencarnar | `spell.reincarnate` | block 1 | …forma un nuevo c uerpo y llama… | …forma un nuevo cuerpo y llama… |
| Reencarnar | `spell.reincarnate` | block 3 | …la especie y r ecuerda su vida… | …la especie y recuerda su vida… |
| Resurrección | `spell.resurrection` | block 1 | …cierra todas las h eridas mortales y… | …cierra todas las heridas mortales y… |
| Invertir la gravedad | `spell.reverse-gravity` | material | …y virutas de h ierro… | …y virutas de hierro… |
| Llama sagrada | `spell.sacred-flame` | summary | …desciende sobre una c riatura que puedas… | …desciende sobre una criatura que puedas… |
| Llama sagrada | `spell.sacred-flame` | block 1 | …desciende sobre una c riatura que puedas… | …desciende sobre una criatura que puedas… |
| Llama sagrada | `spell.sacred-flame` | block 1 | …alcance. El objetivo d eberá superar una… | …alcance. El objetivo deberá superar una… |
| Cambiar de forma | `spell.shapechange` | summary | …criatura hasta que t ermine el conjuro… | …criatura hasta que termine el conjuro… |
| Cambiar de forma | `spell.shapechange` | block 1 | …criatura hasta que t ermine el conjuro… | …criatura hasta que termine el conjuro… |
| Taumaturgia | `spell.thaumaturgy` | block 5 | …elección dentro del a lcance. Por ejemplo,… | …elección dentro del alcance. Por ejemplo,… |
| Taumaturgia | `spell.thaumaturgy` | block 5 | …susurros de mal a güero.… | …susurros de mal agüero.… |
| Resurrección verdadera | `spell.true-resurrection` | block 1 | …proporcionar un nuevo c uerpo si el… | …proporcionar un nuevo cuerpo si el… |
| Sirviente invisible | `spell.unseen-servant` | block 1 | …puede realizar tareas s encillas que también… | …puede realizar tareas sencillas que también… |
| Palabra de regreso | `spell.word-of-recall` | block 1 | …se teletransporte contigo a pareceréis en el… | …se teletransporte contigo apareceréis en el… |

## Seen and left as they are

- Six loose spaces, which break no word: "( redondeando" (Recuperación mágica, summary and block 1),
  "( contundente" (Alterar el propio aspecto), "( celestial" (Hallar corcel), "( normalmente" (Disco flotante) and
  "0,03 m ." (Prestidigitación).
- The same defect in other copies, outside this ticket's glossary: some 15 places in the magic items
  (`tests/fixtures/srd/items/magic-items.json`) and 2 in the bestiary (`tests/fixtures/srd/bestiary/es.json`).

## Until the pack is published

The search gives the numbers of a spell apart only when its text is one that was compared
(`src/features/search/domain/checked-spells.json`). Its marks are now those of the corrected texts. Ten spells
had a split word, and their published text is accepted as well (`uncorrected` in `checked-spells.ts`), so that
they keep their numbers before and after the correction is published:
`spell.acid-splash`, `spell.banishment`, `spell.black-tentacles`, `spell.dissonant-whispers`,
`spell.enthrall`, `spell.freezing-sphere`, `spell.globe-of-invulnerability`, `spell.lightning-bolt`,
`spell.polymorph` and `spell.sacred-flame`.
