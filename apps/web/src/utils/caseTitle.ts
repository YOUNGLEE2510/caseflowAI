export function defaultCaseTitle(description: string, fallback: string) {
  const sentence = description.split(/[.!?]+(?=\s|$)|\n/).map(part => part.replace(/\s+/g, " ").trim()).find(Boolean);
  return (sentence || fallback).slice(0, 120).trim();
}
