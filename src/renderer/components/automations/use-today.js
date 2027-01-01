import React from 'react'

const today = () => new Date().toDateString()

/** Renders the caller again when the day changes, for texts that name a day or leave today's date out. */
export default function useToday() {
  const [day, setDay] = React.useState(today)
  React.useEffect(() => {
    const timer = setInterval(() => setDay(today()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return day
}

/** A preview uses the same minute boundary as a newly saved interval. */
export function useScheduleTime() {
  const [now, setNow] = React.useState(Date.now)
  React.useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), 60_000 - (Date.now() % 60_000))
    return () => clearTimeout(timer)
  }, [now])
  return now
}
