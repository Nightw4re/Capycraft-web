export function factScrollControls({ scrollHeight, clientHeight, scrollTop }: {
  scrollHeight: number; clientHeight: number; scrollTop: number;
}) {
  const end = scrollHeight - clientHeight;
  return { up: scrollTop > 1, down: end - scrollTop > 1 };
}
