#!/usr/bin/env bash
# Лёгкая нагрузка, чтобы Oracle не счёл бесплатную VM простаивающей и не забрал её.
# Oracle забирает VM, если за 7 дней 95-й перцентиль загрузки CPU < 20% (и сеть < 20%).
# Здесь: каждый час 12 минут по ~40% на каждое ядро (20% времени выше порога), остальное время — ноль.
# Работает с самым низким приоритетом (nice 19), боту не мешает.
BURN_MIN=${BURN_MIN:-12}
DUTY_ON=${DUTY_ON:-0.4}
DUTY_OFF=${DUTY_OFF:-0.6}
burn_core() {
  local end=$((SECONDS + BURN_MIN * 60))
  while [ $SECONDS -lt $end ]; do
    timeout "$DUTY_ON" sh -c 'while :; do :; done'
    sleep "$DUTY_OFF"
  done
}
while true; do
  for _ in $(seq "$(nproc)"); do burn_core & done
  wait
  sleep $(( (60 - BURN_MIN) * 60 ))
done
