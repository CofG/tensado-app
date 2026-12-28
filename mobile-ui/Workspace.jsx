'use dom';
import React, { useEffect, useState } from "react";
import App from "./App";
import { bridge } from "./services/bridge";
import "./compiled.css";

export default function Workspace({native, transport, persist, share, getItem, setItem}) {
  const [ready,setReady] = useState(false);
  useEffect(() => {
    Object.assign(bridge,{transport:native ? transport : null, persist, share:native ? share : null, getItem:native ? getItem : null, setItem:native ? setItem : null});
    setReady(true);
    let top = null;
    function start(event) {
      const target = event.target.closest("main, [class*='overflow-y-auto']");
      top = (target?.scrollTop || window.scrollY) <= 0 ? event.touches[0].clientY : null;
    }
    function end(event) {
      if (top !== null && event.changedTouches[0].clientY - top > 90) window.dispatchEvent(new Event("refresh-mobile"));
      top = null;
    }
    document.addEventListener("touchstart", start, {passive:true});
    document.addEventListener("touchend", end);
    return () => { document.removeEventListener("touchstart",start); document.removeEventListener("touchend",end); };
  },[native,transport,persist,share,getItem,setItem]);
  return ready ? <div className="workspace-root"><App/></div> : null;
}
