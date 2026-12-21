# ARIA Voice Studio

## Platform

Web, local PC application, Thai interface. Separate from the shipped ARIA frontend.

## Users and job

The Owner wants to create a voice from their own or authorized recording, hear samples, then apply a preferred voice to ARIA. Confirmed in this chat on 2 November 2026. Preserve the original voice as a reversible option.

## Stack

Existing FastAPI/Python F5 environment; buildless HTML/CSS/JavaScript. Uses the existing loopback F5 service and guards. No cloud upload, additional model or training required. Inherits ARIA Rose & Ribbon colors and Thai-first controls.

## Boundaries

User supplies reference WAV and exact transcript. No STT or existing Owner recordings are read for testing. Saving a profile does not activate it. Activation requires a completed preview; UI asks the user to play it first. Existing generated audio stays unchanged. Model cache and auth remain server-side.
