import { mount } from "svelte";
import App from "./App.svelte";
import "./app.css";
import { initErrorReporting, readConfig } from "../lib/errors";

const target = document.getElementById("app");
if (!target) throw new Error("#app mount point missing");

const roomId = target.dataset.roomId ?? "";
void initErrorReporting(readConfig(target.dataset), roomId);
mount(App, { target, props: { roomId } });
