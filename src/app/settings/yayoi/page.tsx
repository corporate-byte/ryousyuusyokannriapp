import Link from "next/link";
import { appContext } from "@/lib/server/context";
import { Disclaimer } from "@/components/disclaimer";
import { YayoiExport } from "./export";

export default async function YayoiPage() {
  const { profile } = await appContext();
  const product = profile.entity_type === "sole" ? "やよいの青色申告 オンライン" : "弥生会計 オンライン";
  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-10">
      <div>
        <Link href="/settings" className="text-sm text-blue-700">← 設定</Link>
        <h1 className="mt-1 text-lg font-bold">弥生で申告する</h1>
        <p className="text-sm text-neutral-600">
          このアプリの仕訳を「弥生インポート形式」のファイルにします。{product}（デスクトップ版の弥生会計・やよいの青色申告も可）に取り込めば、
          そのまま決算書・申告書づくりに進めます。
        </p>
      </div>

      <YayoiExport />

      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-bold">弥生での取り込み方</h2>
        <ol className="list-decimal space-y-1 pl-5">
          <li>上のボタンでファイルを保存（パソコンで開くのがおすすめ）</li>
          <li>パソコンのブラウザで弥生を開き、メニューの［高度な機能］（画面によっては左下の［高度なメニュー］）→［弥生データのインポート］を開く（スマホアプリには無い機能です）</li>
          <li>［ファイルの選択］で保存したファイルを選んで［次へ］。科目の確認画面が出たら同じ名前の科目を選んで［次へ］→［インポート開始］</li>
                    <li>付箋（黄色の印）が付いた仕訳は、消費税の税率を推定したものです。領収書と見比べてください</li>
          <li>{profile.entity_type === "sole" ? "年の始めの残高（元入金など）は取り込めないので、弥生の期首残高の画面で入力してください" : "期首残高は弥生の期首残高の画面で入力してください"}</li>
        </ol>
      </section>

      <section className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
        <p className="font-bold">気をつけること</p>
        <p>・同じファイルを2回取り込むと、仕訳が2重になります。取り込み直すときは弥生側の仕訳を先に消してください。</p>
        <p>{profile.entity_type === "sole"
          ? "・科目は弥生の初期設定の科目名に合わせて書き出します（会議費・新聞図書費・研修費・諸会費は「雑費」にして摘要の先頭に元の科目名を残す、電子マネーは「その他の預金」）。弥生で科目名を変えていたり、非表示にしている科目があると取り込めないことがあります。"
          : "・勘定科目は名前で合わせます。弥生に同じ名前の科目が無いと取り込めないので、表示された科目が弥生にあるか確認し、無ければ弥生で追加してください。"}</p>
        <p>・弥生 オンラインは「前年の1月1日以降」の取引しか取り込めません。1ファイル1000行を超える分は自動で分けています。</p>
        <p>・消費税の税区分は、設定が「課税事業者」のときだけ付けます（免税・わからない場合は「対象外」）。</p>
      </section>

      <Disclaimer />
    </main>
  );
}
