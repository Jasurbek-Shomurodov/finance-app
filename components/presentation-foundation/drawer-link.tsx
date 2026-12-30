"use client";
import Link from 'next/link';
import { useState, type ComponentProps } from 'react';

/** An in-app link. Its page is fetched as soon as the pointer, a finger or the keyboard reaches it, so the tap that follows
 * opens it without waiting for the server; fetching every link in view would ask for a dozen pages on each load. */
export function DrawerLink({onClick,onPointerEnter,onFocus,...props}:ComponentProps<typeof Link>){
 const [reached,setReached]=useState(false);
 return <Link prefetch={reached?true:undefined} {...props} onPointerEnter={event=>{setReached(true);onPointerEnter?.(event);}} onFocus={event=>{setReached(true);onFocus?.(event);}} onClick={event=>{
  onClick?.(event);
  if(event.defaultPrevented||!event.shiftKey||event.button!==0)return;
  event.preventDefault();
  window.open(event.currentTarget.href,'_blank','noopener,noreferrer');
 }}/>;
}
