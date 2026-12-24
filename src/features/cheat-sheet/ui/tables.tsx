import { useContext, useId, type CSSProperties } from 'react'
import { travelPace, type Both, type SheetTable } from '../content'
import { AtAGlance } from './at-a-glance'
import { SectionTitle } from './line'
import { useWording } from './use-wording'

const ruleOf = ({ id, entry }: SheetTable) => (entry ? { entry, line: id } : undefined)

export function TableSection({ table }: { table: SheetTable }) {
  const { write } = useWording()
  const title = useId()
  const atAGlance = useContext(AtAGlance)
  return (
    <section className="chs-section">
      <div id={title}>
        <SectionTitle
          title={write((atAGlance && table.glance) || table.title)}
          rule={ruleOf(table)}
        />
      </div>
      <table className="chs-table" aria-labelledby={title}>
        <thead>
          <tr>
            {table.columns.map((column, at) => (
              <th key={at} scope="col">
                <span className={at === 0 ? 'visually-hidden' : undefined}>{write(column)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((cells, row) => (
            <tr key={row}>
              {cells.map((cell, at) =>
                at === 0 ? (
                  <th key={at} scope="row">
                    {write(cell.text)}
                    {cell.detail && !atAGlance && <small> {write(cell.detail)}</small>}
                  </th>
                ) : (
                  <td key={at}>{write(cell.text)}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

/** Names with one number each, in two columns read downwards. */
export function PairsSection({ table }: { table: SheetTable }) {
  const { write } = useWording()
  const atAGlance = useContext(AtAGlance)
  return (
    <section className="chs-section">
      <SectionTitle
        title={write((atAGlance && table.glance) || table.title)}
        rule={ruleOf(table)}
      />
      <Pairs
        pairs={table.rows.map(([name, value]) => ({
          name: (atAGlance && name!.glance) || name!.text,
          value: write(value!.text),
        }))}
      />
    </section>
  )
}

function Pairs({ pairs }: { pairs: { name: Both; value: string }[] }) {
  const { write } = useWording()
  const half = { '--chs-half': Math.ceil(pairs.length / 2) } as CSSProperties
  return (
    <dl className="chs-pairs" style={half}>
      {pairs.map(({ name, value }) => (
        <div key={value}>
          <dt>{write(name)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** "6 km/h": the number is what is looked for. */
function Measure({ text }: { text: string }) {
  const [, number, unit] = /^([\d.,]+)(.*)$/.exec(text) ?? [null, text, '']
  return (
    <>
      <b>{number}</b>
      {unit}
    </>
  )
}

export function PaceSection() {
  const { write } = useWording()
  const atAGlance = useContext(AtAGlance)
  return (
    <section className="chs-section">
      <SectionTitle title={write(travelPace.title)} />
      <ul className="chs-pace">
        {travelPace.rows.map((pace) => (
          <li key={pace.id}>
            <span>{write(pace.name)}</span>{' '}
            <span>
              <Measure text={write(pace.hour)} />
            </span>{' '}
            <span>
              <Measure text={write(atAGlance ? pace.glance : pace.day)} />
            </span>{' '}
            <small>{write(pace.text)}</small>
          </li>
        ))}
      </ul>
    </section>
  )
}
