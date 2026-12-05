// RYT-209: marcas junto a los precios y correcciones que el DM aplica desde la Tesorería. Las cantidades llegan formateadas ("415 po").
export const fixEs = {
  'fix.action': 'Corregir',
  'fix.actionAria': 'Corregir: {{what}}',

  'fix.mark.M1': 'Se revende con ganancia: {{character}} gana {{profitGp}} por unidad',
  'fix.mark.M2': 'Se compra aquí y se vende en {{shopB}}: {{profitGp}} por unidad',
  'fix.mark.M3': 'Suministros a {{eachGp}} cada uno; referencia {{rationGp}}',
  'fix.mark.C2.high': 'Alto para {{rarityLower}}: referencia {{refGp}}',
  'fix.mark.C2.low': 'Bajo para {{rarityLower}}: referencia {{refGp}}',
  'fix.mark.C4.consumable': 'Precio de permanente · ref. {{fixGp}}',
  'fix.mark.C4.permanent': 'Precio de consumible · ref. {{fixGp}}',
  'fix.mark.C1.high': 'Más caro que en {{shopLow}} ({{lowGp}})',
  'fix.mark.C1.low': 'Más barato que en {{shopHigh}} ({{highGp}})',

  'fix.sheet.choose': 'Elige cómo corregirlo',
  'fix.sheet.changes': 'Qué cambia',
  'fix.sheet.to': 'a',
  'fix.sheet.clears_one': 'También desaparece {{count}} hallazgo',
  'fix.sheet.clears_other': 'También desaparecen {{count}} hallazgos',
  'fix.sheet.raises_one': 'Con esto aparece {{count}} hallazgo nuevo',
  'fix.sheet.raises_other': 'Con esto aparecen {{count}} hallazgos nuevos',
  'fix.sheet.raisesHelp': 'Elige otra forma, o aplícala y corrige después ese hallazgo.',
  'fix.sheet.apply': 'Aplicar corrección',
  'fix.sheet.applyMany': 'Aplicar {{count}} cambios',
  'fix.sheet.gone': 'Este hallazgo ya no existe: alguien lo corrigió.',

  'fix.field.price': 'Precio',
  'fix.field.stock': 'Existencias',
  'fix.field.resale': 'Reventa',
  'fix.field.mode': 'Modo',
  'fix.field.value': 'Valor',
  'fix.field.rarity': 'Rareza',
  'fix.field.modifier': 'Modificador',
  'fix.value.resale': '{{value}} %',
  'fix.value.modifier': '{{value}} %',
  'fix.value.none': 'sin valor',
  'fix.value.unlimited': 'sin límite',
  'fix.mode.auto': 'Automático',
  'fix.mode.approval': 'Con aprobación',

  'fix.option.resale': 'Baja la reventa de {{subject}} al {{after}} %',
  'fix.option.sellerResale': 'Baja la reventa de {{subject}} al {{after}} %',
  'fix.option.modifier': 'Sube el modificador de {{subject}} en {{where}} al {{after}} %',
  'fix.option.price': 'Fija el precio de {{subject}} en {{where}} a {{after}}',
  'fix.option.align_one': 'Fija {{subject}} a {{after}}',
  'fix.option.align_other': 'Iguala {{count}} precios a {{after}}',
  'fix.option.value_one': 'Fija el precio de {{subject}} a {{after}}',
  'fix.option.value_other': 'Fija {{count}} precios de {{subject}} a {{after}}',
  'fix.option.valueListing': 'Fija valor y precio en {{where}} a {{after}}',
  'fix.option.rarity': 'Cambia la rareza de {{subject}} a {{after}}',
  'fix.option.rarityValue':
    'Cambia la rareza de {{subject}} a {{after}} y lleva su precio a la referencia',
  'fix.option.merge': 'Fusiona {{source}} en {{target}}',

  'fix.merge.button': 'Fusionar objetos',
  'fix.merge.confirmTitle': 'Una fusión no se puede deshacer',
  'fix.merge.confirmBody':
    '{{source}} desaparece y todo lo que lo usaba (ventas, inventarios, historial) pasa a {{target}}. Un pedido o intercambio en curso bloquea la fusión.',
  'fix.merge.confirm': 'Fusionar y conservar {{target}}',
  'fix.merge.back': 'Volver',
  'fix.merged': '{{source}} se fusionó en {{target}}.',

  'fix.done_one': 'Corregido: {{count}} cambio aplicado.',
  'fix.done_other': 'Corregido: {{count}} cambios aplicados.',
  'fix.undo': 'Deshacer',
  'fix.undoAria': 'Deshacer la corrección',
  'fix.undone': 'Corrección deshecha: vuelven los valores anteriores.',
  'fix.undoStale':
    'No se puede deshacer: algo cambió después de la corrección y no se restauró nada. Corrígelo a mano.',
  'fix.undoFailed': 'No se pudo deshacer. No se ha cambiado nada.',

  'fix.error.stale':
    'Alguien lo ha cambiado mientras tanto. Revisa los valores y corrige de nuevo.',
  'fix.error.forbidden': 'Solo el DM de la campaña puede corregir precios.',
  'fix.error.invalid': 'Esta corrección ya no es válida. No se ha cambiado nada.',
  'fix.error.quota':
    'Demasiadas correcciones en poco tiempo. Espera un momento e inténtalo de nuevo.',
  'fix.error.unavailable': 'No se pudo aplicar la corrección. No se ha cambiado nada.',
  'fix.error.open': 'Un pedido o intercambio en curso usa uno de estos objetos. Ciérralo primero.',

  'fix.resale.safe':
    'Hasta el {{limit}} % nadie gana comprando aquí y revendiendo ({{character}} tiene un modificador de {{modifier}} %).',
  'fix.resale.over':
    '{{character}} gana {{profitGp}} por unidad comprando aquí y revendiendo con esta reventa. Déjala en {{limit}} % o menos.',
  'fix.resale.overLive':
    '{{character}} gana comprando aquí y revendiendo. Déjala en {{limit}} % o menos.',
  'fix.resale.safeLive': 'La reventa vuelve a estar dentro del límite.',
  'fix.modifier.overLive': 'Con este modificador se gana comprando y revendiendo aquí.',
  'fix.modifier.over':
    'Con este modificador y la reventa del {{resale}} % de la tienda, comprar y revender gana {{profitGp}} por unidad. Deja el modificador en {{min}} % o más, o baja la reventa.',

  'fix.proposal.title_one': 'Choca con la carta ({{count}})',
  'fix.proposal.title_other': 'Choca con la carta ({{count}})',
  'fix.proposal.allotment_one':
    'Añade {{added}} objeto {{rarityLower}}; el grupo pasaría a tener {{held}} y la carta prevé {{due}} al nivel {{level}}.',
  'fix.proposal.allotment_other':
    'Añade {{added}} objetos {{rarityPlural}}; el grupo pasaría a tener {{held}} y la carta prevé {{due}} al nivel {{level}}.',
  'fix.proposal.tier':
    '{{item}} ({{rarityLower}}) está muy por encima de lo que se espera al nivel {{level}}.',
  'fix.proposal.band.high':
    '{{item}} vale {{priceGp}}, por encima de la banda de {{rarityLower}}: referencia {{refGp}}.',
  'fix.proposal.band.low':
    '{{item}} vale {{priceGp}}, por debajo de la banda de {{rarityLower}}: referencia {{refGp}}.',

  'fix.item.title': 'Precio de referencia',
  'fix.item.line': '{{refGp}}',
  'fix.item.source.pack':
    'El precio del objeto en el paquete, por el índice de precios de la carta.',
  'fix.item.source.rarity': 'El valor SRD de un objeto {{rarityLower}}{{baseText}}.',
  'fix.item.source.consumable':
    'El valor SRD de un objeto {{rarityLower}}, a la mitad por ser consumible{{baseText}}.',
  'fix.item.source.priceless':
    'Los artefactos no tienen precio: fija uno solo si la historia lo pide.',
  'fix.item.rarity.fits': 'Sus bonificadores encajan con su rareza {{rarityLower}}.',
  'fix.item.rarity.implied':
    'Sus bonificadores son los de un objeto {{impliedLower}}, no {{rarityLower}}.',
  'fix.item.band.within':
    'Su valor de {{valueGp}} está dentro de la banda de {{rarityLower}} ({{lowGp}} a {{highGp}}).',
  'fix.item.band.outside':
    'Su valor de {{valueGp}} está fuera de la banda de {{rarityLower}} ({{lowGp}} a {{highGp}}).',
  'fix.item.band.none': 'Aún no tiene valor: fija uno para compararlo con la banda.',
} as const
