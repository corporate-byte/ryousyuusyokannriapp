export function Disclaimer({ compact = false }: { compact?: boolean }) {
  return (
    <p className={`text-neutral-500 ${compact ? "text-[11px]" : "text-xs"}`}>
      ※AIの読み取りや勘定科目は「提案」です。最終判断はご自身の責任で行ってください。不安な時は税理士へご相談ください。
    </p>
  );
}
