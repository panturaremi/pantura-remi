// Logo dan info mesin pencari halaman game.
(() => {
  const title = "Pantura Remi — Game Remi 13 Kartu Online";
  const desc = "Pantura Remi, game kartu remi 13 kartu online untuk 2–4 pemain. Main ranked, classic, room bersama teman, atau lawan bot.";
  const add = (tag, attrs) => document.head.append(Object.assign(document.createElement(tag), attrs));
  document.title = title;
  add("meta", { name: "description", content: desc });
  add("link", { rel: "canonical", href: "https://panturaremi.my.id/" });
  add("link", { rel: "icon", href: "/logo.svg", type: "image/svg+xml" });
  add("style", { textContent: '.brand::before{content:"";width:34px;height:34px;background:url(/logo.svg) center/contain no-repeat}.ov .box::before{content:"";display:block;height:110px;margin-bottom:8px;background:url(/logo.svg) center/contain no-repeat}' });
  const rename = () => { const b = document.querySelector(".brand"); if (b) b.textContent = "Pantura Remi"; };
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", rename); else rename();
})();
