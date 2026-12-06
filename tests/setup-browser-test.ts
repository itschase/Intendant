if('window' in globalThis&&!('ResizeObserver' in globalThis)){
  // jsdom has no layout engine; component tests still exercise DOM and keyboard behavior.
  Object.defineProperty(globalThis,'ResizeObserver',{configurable:true,value:class TestResizeObserver{
    observe(){}
    unobserve(){}
    disconnect(){}
  }});
}
